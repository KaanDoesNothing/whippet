/**
 * Server side of the browser runtime (decision 0191): bundles `src/client/index.ts` for the browser, names it by a
 * hash of its content and serves it under the plugin's `path`. This module runs on the server and is never part
 * of the bundle it builds.
 *
 * From source (development, tests, an app run without `whippet build`) the runtime is bundled in memory the first
 * time a page needs it. `whippet build` writes the bundle into the output (`_whippet/runtime.js`), because the
 * built server no longer has the sources next to it; a production server reads that file when it exists.
 *
 * The runtime is a core and lazy chunks (decisions 0612 and 0613): each chunk listed in `./chunks.ts` is bundled on
 * its own and served next to the core as `<path>/runtime/<hash>.js`. A page whose HTML shows it needs a chunk gets
 * a `modulepreload` link for it, so its first use does not wait for the network.
 */
import { dirname, join, resolve } from "node:path";

/** The runtime's file inside a build output, written by `whippet build`. */
export const RUNTIME_FILE = "_whippet/runtime.js";

/** The runtime's lazy chunks inside a build output (decision 0612): a JSON array of {@link RuntimeChunk}. */
export const RUNTIME_CHUNKS_FILE = "_whippet/runtime-chunks.json";

/** The runtime's source entry, resolved next to this module. */
const ENTRY = join(import.meta.dir, "index.ts");
/** The lazy loader, whose imports the bundle rewrites to the chunks' files. */
const LOADER = join(import.meta.dir, "chunks.ts");
/** One chunk line of the loader: `name: lazy(() => import("./file"))`. */
const CHUNK_LINE = /^\s*(\w+): lazy\(\(\) => import\("\.\/([\w-]+)"\)\),$/gm;

/**
 * What in a page's HTML shows that it will use a chunk at once, so `@whippetHead` preloads it. Escaped text
 * cannot hold a quote, so only real attributes match. Chunks without a marker load on first use.
 */
const PRELOAD: Readonly<Record<string, string>> = {
  // A modal dialog opens as soon as the runtime starts.
  dialog: " data-w-modal",
  // A file input of a live form uploads as soon as a file is chosen.
  upload: ' type="file"',
};

/**
 * The runtime's stylesheet (decision 0271), linked next to the script so it applies before the script runs. Live
 * roots and the compiler's wrappers take no box, as their inline `style` did before (0180), and `hidden` from
 * `show` wins over the page's own `display`. A file rather than an inline style, so a strict `style-src` works.
 */
export const RUNTIME_CSS =
  "[data-whippet],[data-w-wrap]{display:contents}[data-w-show][hidden]{display:none!important}";

/**
 * The first 16 hex digits of the SHA-256 of `text`: the name of a content-addressed file.
 *
 * @example
 * ```ts
 * contentHash("a { color: red }"); // sixteen hex characters
 * ```
 */
export function contentHash(text: string): string {
  return new Bun.CryptoHasher("sha256").update(text).digest("hex").slice(0, 16);
}

/**
 * One lazy chunk of the runtime (decision 0612): its name in `./chunks.ts`, its file next to the core and its code.
 *
 * @example
 * ```ts
 * const chunk: RuntimeChunk = { name: "upload", file: "3f9a0c1d2e4b5a6c.js", code };
 * ```
 */
export interface RuntimeChunk {
  readonly name: string;
  readonly file: string;
  readonly code: string;
}

/**
 * The browser runtime's files: the core every live page loads, and its lazy chunks.
 *
 * @example
 * ```ts
 * const { code, chunks } = await bundleRuntimeFiles();
 * ```
 */
export interface RuntimeFiles {
  readonly code: string;
  readonly chunks: readonly RuntimeChunk[];
}

/** One minified browser module, and the source files it holds. */
async function bundleBrowser(
  entry: string,
  what: string,
  plugins: Bun.BunPlugin[] = [],
): Promise<{ readonly code: string; readonly inputs: readonly string[] }> {
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "esm",
    minify: true,
    metafile: true,
    throw: false,
    plugins,
  });
  const output = result.outputs.find((item) => item.kind === "entry-point");
  if (!result.success || output === undefined) {
    const reasons = result.logs.map((log) => log.message).join("\n");
    throw new Error(`whippet: could not bundle ${what}.\n${reasons}`);
  }
  // Only files with code in the output: a type-only import is listed too, with no bytes.
  const inputs = Object.values(result.metafile?.outputs ?? {}).flatMap((item) =>
    Object.entries(item.inputs)
      .filter(([, input]) => input.bytesInOutput > 0)
      .map(([path]) => resolve(path)),
  );
  return { code: await output.text(), inputs };
}

/**
 * Bundles `entry` as a core and the lazy chunks its `loader` lists, each on its own (decisions 0612 and 0647).
 * The core loads a chunk from `./<hash>.js` beside its own URL. A chunk that bundles a source file the core holds
 * too would give the page two copies of its state, so that fails the build. `what` names the core in errors.
 *
 * @example
 * ```ts
 * const { code, chunks } = await bundleWithChunks(entry, join(dir, "chunks.ts"), "the navigation script");
 * ```
 */
export async function bundleWithChunks(entry: string, loaderFile: string, what: string): Promise<RuntimeFiles> {
  const loader = await Bun.file(loaderFile).text();
  const lines = [...loader.matchAll(CHUNK_LINE)];
  // A reformatted loader would quietly put every chunk back into the core.
  if (lines.length === 0) throw new Error(`whippet: no chunk lines found in ${loaderFile}; keep one chunk per line.`);
  const chunks = await Promise.all(
    lines.map(async ([line, name = "", module = ""]) => {
      const built = await bundleBrowser(join(dirname(loaderFile), `${module}.ts`), `${what}'s chunk ${name}`);
      return { name, line, module, file: `${contentHash(built.code)}.js`, ...built };
    }),
  );
  let rewritten = loader;
  for (const chunk of chunks) {
    // A relative import resolves next to the core's own URL at run time; the plugin below keeps it external.
    const line = chunk.line.replace(`import("./${chunk.module}")`, `import("./${chunk.file}")`);
    rewritten = rewritten.replace(chunk.line, () => line);
  }
  const core = await bundleBrowser(entry, what, [
    {
      name: "whippet-runtime-chunks",
      setup(build) {
        build.onResolve({ filter: /^\.\/[a-f0-9]{16}\.js$/ }, (args) => ({ path: args.path, external: true }));
        build.onLoad({ filter: /[\\/]chunks\.ts$/ }, (args) =>
          resolve(args.path) === resolve(loaderFile) ? { contents: rewritten, loader: "ts" } : undefined,
        );
      },
    },
  ]);
  const inCore = new Set(core.inputs);
  for (const chunk of chunks) {
    const shared = chunk.inputs.find((input) => inCore.has(input));
    if (shared !== undefined) {
      throw new Error(
        `whippet: ${what}'s chunk ${chunk.name} bundles ${shared}, which the core holds too. Pass what it needs ` +
          "in from the core instead of importing it (decision 0612).",
      );
    }
  }
  return { code: core.code, chunks: chunks.map(({ name, file, code }) => ({ name, file, code })) };
}

/**
 * Bundles the browser runtime (decision 0360): the core, one minified ES module with no dependencies, and each
 * lazy chunk of `./chunks.ts` on its own (decision 0612).
 *
 * @example
 * ```ts
 * const { code, chunks } = await bundleRuntimeFiles();
 * ```
 */
export function bundleRuntimeFiles(): Promise<RuntimeFiles> {
  return bundleWithChunks(ENTRY, LOADER, "the browser runtime");
}

/**
 * Bundles the browser runtime's core (decision 0360); {@link bundleRuntimeFiles} gives its lazy chunks too.
 *
 * @example
 * ```ts
 * const code = await bundleRuntime();
 * ```
 */
export async function bundleRuntime(): Promise<string> {
  return (await bundleRuntimeFiles()).code;
}

/**
 * The `modulepreload` links of the chunks `html` shows it needs (see {@link PRELOAD}), served under `prefix`.
 *
 * @example
 * ```ts
 * preloadLinks(chunks, '<dialog data-w-modal="">', "/_whippet/runtime/"); // '<link rel="modulepreload" …>'
 * ```
 */
export function preloadLinks(chunks: readonly RuntimeChunk[], html: string, prefix: string): string {
  return chunks
    .filter((chunk) => {
      const marker = PRELOAD[chunk.name];
      return marker !== undefined && html.includes(marker);
    })
    .map((chunk) => `<link rel="modulepreload" href="${prefix}${chunk.file}">`)
    .join("");
}

const CHUNK_FILE = /^[a-f0-9]{16}\.js$/;

/**
 * The lazy chunks a build wrote under `root` (`list`, by default {@link RUNTIME_CHUNKS_FILE}), or none when the file is missing or not
 * what `whippet build` writes.
 *
 * @example
 * ```ts
 * for (const chunk of await readRuntimeChunks(stage)) await Bun.write(join(out, chunk.file), chunk.code);
 * ```
 */
export async function readRuntimeChunks(
  root: string,
  list: string = RUNTIME_CHUNKS_FILE,
): Promise<readonly RuntimeChunk[]> {
  const file = Bun.file(join(root, list));
  if (!(await file.exists())) return [];
  const data: unknown = await file.json();
  if (!Array.isArray(data)) return [];
  return data.flatMap((item: unknown): RuntimeChunk[] => {
    if (typeof item !== "object" || item === null) return [];
    const name: unknown = Reflect.get(item, "name");
    const chunkFile: unknown = Reflect.get(item, "file");
    const code: unknown = Reflect.get(item, "code");
    const valid = typeof name === "string" && typeof chunkFile === "string" && typeof code === "string";
    return valid && CHUNK_FILE.test(chunkFile) ? [{ name, file: chunkFile, code }] : [];
  });
}

/** The bundle, the URL it is served at, and its lazy chunks. */
interface Runtime {
  readonly code: string;
  readonly url: string;
  readonly chunks: readonly RuntimeChunk[];
}

/**
 * Options of {@link createRuntimeAsset}.
 *
 * @example
 * ```ts
 * const options: RuntimeAssetOptions = { root: "/repo/site", production: false, path: "/_whippet" };
 * ```
 */
export interface RuntimeAssetOptions {
  /** The plugin's root: a build output keeps the runtime at `<root>/_whippet/runtime.js`. */
  readonly root: string;
  /** Read the build's runtime file when it exists, instead of bundling from source. */
  readonly production: boolean;
  /** The plugin's `path`; the runtime is served at `<path>/runtime/<hash>.js`. */
  readonly path: string;
}

/** The runtime of one plugin: the tags that load it and the handler that serves it. */
export interface RuntimeAsset {
  /**
   * `<script type="module" src="…">` for the head of a page with a live component, and `modulepreload` links for
   * the chunks the page's `html` shows it needs (decision 0612).
   */
  readonly script: (html?: string) => Promise<string>;
  /** `<link rel="stylesheet" href="…">` for the runtime's stylesheet, {@link RUNTIME_CSS}. */
  readonly stylesheet: () => string;
  /** The script's URL, which pages' client bundles import (decision 0271). */
  readonly url: () => Promise<string>;
  /** Answers `GET <path>/runtime/<hash>.js`, or returns `null` for any other request. */
  readonly serve: (request: Request) => Promise<Response | null>;
}

/**
 * Creates the runtime asset of a plugin. Nothing is bundled or read until the first live page or runtime request.
 *
 * @example
 * ```ts
 * const runtime = createRuntimeAsset({ root, production: false, path: "/_whippet" });
 * const tag = await runtime.script(); // '<script type="module" src="/_whippet/runtime/3f9a….js"></script>'
 * ```
 */
export function createRuntimeAsset(options: RuntimeAssetOptions): RuntimeAsset {
  const prefix = `${options.path}/runtime/`;
  let loading: Promise<Runtime> | null = null;
  const load = (): Promise<Runtime> => {
    if (loading === null) {
      loading = (async () => {
        const built = Bun.file(join(options.root, RUNTIME_FILE));
        const files =
          options.production && (await built.exists())
            ? { code: await built.text(), chunks: await readRuntimeChunks(options.root) }
            : await bundleRuntimeFiles();
        return { ...files, url: `${prefix}${contentHash(files.code)}.js` };
      })();
      // A failed bundle is tried again on the next page, after the error reached the developer.
      loading.catch(() => {
        loading = null;
      });
    }
    return loading;
  };

  const css = `${prefix}${contentHash(RUNTIME_CSS)}.css`;
  return {
    stylesheet: () => `<link rel="stylesheet" href="${css}">`,
    url: async () => (await load()).url,
    async script(html = "") {
      const { url, chunks } = await load();
      // The URL is the plugin path (checked at startup to be `[\w\-./]`) and hex, so it needs no escaping.
      return `<script type="module" src="${url}"></script>${preloadLinks(chunks, html, prefix)}`;
    },
    async serve(request) {
      if (request.method !== "GET" && request.method !== "HEAD") return null;
      const { pathname } = new URL(request.url);
      if (!pathname.startsWith(prefix)) return null;
      if (pathname === css) return asset(request, RUNTIME_CSS, "text/css; charset=utf-8");
      const runtime = await load();
      if (pathname === runtime.url) return asset(request, runtime.code, "text/javascript; charset=utf-8");
      const chunk = runtime.chunks.find((item) => pathname === `${prefix}${item.file}`);
      return chunk === undefined ? null : asset(request, chunk.code, "text/javascript; charset=utf-8");
    },
  };
}

/**
 * Answers a request for a content-hashed file of the runtime: cached for a year, never sniffed.
 *
 * @example
 * ```ts
 * return asset(request, code, "text/javascript; charset=utf-8");
 * ```
 */
export function asset(request: Request, body: string, contentType: string): Response {
  return new Response(request.method === "HEAD" ? null : body, {
    headers: {
      "content-type": contentType,
      // The name is a hash of the content, so it never changes.
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
