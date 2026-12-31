/**
 * Server side of the helper scripts (decision 0517): the toasts script (`toasts: true`) and the shortcuts script
 * (pages that list a `data-shortcut`), each bundled from source on first use and served at
 * `<path>/ui/<hash>.js`. `@whippetHead` links them only where they are needed, so the runtime every live page
 * loads does not grow. `whippet build` writes the ones an app uses to `_whippet/ui/`, which a production server
 * reads instead of bundling from source (decision 0594). This module runs on the server and is never part of a
 * browser bundle.
 */
import { join } from "node:path";
import { asset, contentHash } from "../asset";

/** The helper scripts by name, with their source entry. */
const ENTRIES = {
  toasts: join(import.meta.dir, "..", "toast", "entry.ts"),
  shortcuts: join(import.meta.dir, "..", "shortcuts", "entry.ts"),
} as const;

/** The name of a helper script. */
export type HelperScript = keyof typeof ENTRIES;

/**
 * Each helper script's file inside a build output, written by `whippet build` (decision 0594).
 *
 * @example
 * ```ts
 * UI_FILES.toasts; // "_whippet/ui/toasts.js"
 * ```
 */
export const UI_FILES: Readonly<Record<HelperScript, string>> = {
  toasts: "_whippet/ui/toasts.js",
  shortcuts: "_whippet/ui/shortcuts.js",
};

/**
 * Whether a template's or Markdown page's source lists a keyboard shortcut, so a page could link the shortcuts
 * script. `whippet build` asks it of every source; a false match only writes a file.
 *
 * @example
 * ```ts
 * sourceUsesShortcuts('button(data-shortcut="mod+k")'); // true
 * ```
 */
export function sourceUsesShortcuts(source: string): boolean {
  return /\bdata-shortcut\b/.test(source);
}

/**
 * Bundles one helper script: a minified ES module for browsers, without the runtime.
 *
 * @example
 * ```ts
 * const code = await bundleHelper("toasts");
 * ```
 */
export async function bundleHelper(name: HelperScript): Promise<string> {
  const result = await Bun.build({
    entrypoints: [ENTRIES[name]],
    target: "browser",
    format: "esm",
    minify: true,
    throw: false,
  });
  const output = result.outputs.find((item) => item.kind === "entry-point");
  if (!result.success || output === undefined) {
    const reasons = result.logs.map((log) => log.message).join("\n");
    throw new Error(`whippet: could not bundle the ${name} script.\n${reasons}`);
  }
  return output.text();
}

/**
 * Options of {@link createHelperScripts}.
 *
 * @example
 * ```ts
 * const options: HelperScriptsOptions = { path: "/_whippet", toasts: true };
 * ```
 */
export interface HelperScriptsOptions {
  /** The plugin's `path`. */
  readonly path: string;
  /** The `toasts` option: link the toasts script from every page. */
  readonly toasts: boolean;
  /** The plugin's root: a build output keeps the scripts under `<root>/_whippet/ui/`. */
  readonly root?: string;
  /** Read the build's files when they exist, instead of bundling from source. */
  readonly production?: boolean;
}

/** The helper scripts of one plugin: the tags a page needs and the handler that serves them. */
export interface HelperScripts {
  /** The `<script>` tags for a rendered page: toasts on every page when on, shortcuts when the HTML lists one. */
  readonly head: (html: string) => Promise<string>;
  /** Answers `GET <path>/ui/<hash>.js`, or returns `null` for any other request. */
  readonly serve: (request: Request) => Promise<Response | null>;
}

/**
 * Creates the helper scripts of a plugin. Nothing is bundled until a page needs a script.
 *
 * @example
 * ```ts
 * const helpers = createHelperScripts({ path: "/_whippet", toasts: true });
 * const tags = await helpers.head(html);
 * ```
 */
export function createHelperScripts(options: HelperScriptsOptions): HelperScripts {
  const prefix = `${options.path}/ui/`;
  const loading = new Map<HelperScript, Promise<{ readonly code: string; readonly url: string }>>();
  const load = (name: HelperScript) => {
    let found = loading.get(name);
    if (found === undefined) {
      found = (async () => {
        const built = options.root === undefined ? null : Bun.file(join(options.root, UI_FILES[name]));
        const code =
          options.production === true && built !== null && (await built.exists())
            ? await built.text()
            : await bundleHelper(name);
        return { code, url: `${prefix}${contentHash(code)}.js` };
      })();
      loading.set(name, found);
      // A failed bundle is tried again on the next page, after the error reached the developer.
      found.catch(() => loading.delete(name));
    }
    return found;
  };
  // The URL is the plugin path (checked at startup to be `[\w\-./]`) and hex, so it needs no escaping.
  const tag = async (name: HelperScript) => `<script type="module" src="${(await load(name)).url}"></script>`;
  return {
    async head(html) {
      // Escaped text cannot hold `data-shortcut="` (quotes are escaped), so only a real attribute asks for it.
      const shortcuts = html.includes(' data-shortcut="') ? await tag("shortcuts") : "";
      return (options.toasts ? await tag("toasts") : "") + shortcuts;
    },
    async serve(request) {
      if (request.method !== "GET" && request.method !== "HEAD") return null;
      const { pathname } = new URL(request.url);
      if (!pathname.startsWith(prefix)) return null;
      // Bundled on demand too: a page cached before a restart may ask before any page linked the script.
      // `Object.keys` of the constant ENTRIES are exactly its keys.
      for (const name of Object.keys(ENTRIES) as HelperScript[]) {
        const script = await load(name);
        if (pathname === script.url) return asset(request, script.code, "text/javascript; charset=utf-8");
      }
      return null;
    },
  };
}
