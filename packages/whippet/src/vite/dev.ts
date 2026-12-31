/**
 * Vite's dev server as the browser pipeline of `whippet dev` (decision 0477), for a project with `vite` in its
 * config. It runs in the `whippet dev` process, so it outlives the app process that restarts on every change, and
 * listens on a port of its own. `whippet dev` passes it the page's script requests, same origin:
 *
 * - `<path>/runtime/vite.js`: the browser runtime, served by Vite at the URL the runtime reads its endpoint from;
 * - `<path>/vite/client/page.js?m=…`: one page's client modules (`<file>.whip?whippet-client`), registered with
 *   that runtime;
 * - everything else under `<path>/vite/`: Vite's own files, its client for hot updates among them.
 *
 * Templates still reload through `whippet dev`, which restarts the app; Vite updates what only the browser uses.
 */
import { existsSync } from "node:fs";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { whippetPlugin } from "./plugin";

const BROWSER_RUNTIME = fileURLToPath(new URL("../client/index.ts", import.meta.url));
const PAGE_ID = "\0whippet-dev-page.js";

/**
 * Options of {@link startViteDev}.
 *
 * @example
 * ```ts
 * const options: ViteDevOptions = { root: process.cwd(), path: "/_whippet" };
 * ```
 */
export interface ViteDevOptions {
  /** The project folder, Vite's root. */
  readonly root: string;
  /** The plugin's `path`; Vite's base is `<path>/vite/`. */
  readonly path: string;
  /** The Vite config file, relative to `root`; by default Vite looks for `vite.config.*`. */
  readonly config?: string;
}

/** The running dev server, as `whippet dev` uses it. */
export interface ViteDev {
  /** Answers a request for the runtime or anything under `<path>/vite/`; `null` for every other request. */
  readonly handle: (request: Request) => Promise<Response | null>;
  readonly close: () => Promise<void>;
}

/** A free port on the loopback interface, so Vite's port and the one its client connects to are known. */
function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createNetServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      // A listening TCP server always has an AddressInfo.
      const { port } = probe.address() as AddressInfo;
      probe.close(() => {
        done(port);
      });
    });
  });
}

/**
 * The page module's source: each listed component's client module, registered with the runtime script the page
 * links. The runtime is imported by its absolute URL, so both are one module instance.
 *
 * @example
 * ```ts
 * devPageSource([["app/components/Cart", "/repo/app/components/Cart.whip"]], "/_whippet");
 * ```
 */
export function devPageSource(modules: readonly (readonly [string, string])[], path: string): string {
  const imports = modules.map(
    ([, file], i) => `import m${String(i)} from ${JSON.stringify(`${file}?whippet-client`)};`,
  );
  const entries = modules.map(([id], i) => `${JSON.stringify(id)}: m${String(i)}`);
  return `${imports.join("\n")}
const { register } = await import(/* @vite-ignore */ new URL(${JSON.stringify(`${path}/runtime/vite.js`)}, location.href).href);
register({ ${entries.join(", ")} });
`;
}

/**
 * The components of a page module URL's `m` parameter (`id=file` pairs, files relative to `root`), keeping only
 * templates inside the project, so the URL cannot name any other file.
 *
 * @example
 * ```ts
 * pageModules("m=app%2FCart%3Dapp%2FCart.whip", "/repo"); // [["app/Cart", "/repo/app/Cart.whip"]]
 * ```
 */
export function pageModules(query: string, root: string): [string, string][] {
  const out: [string, string][] = [];
  for (const pair of new URLSearchParams(query).getAll("m")) {
    const match = /^([^=]+)=(.+.whip)$/.exec(pair);
    if (match === null) continue;
    const [, id = "", file = ""] = match;
    const path = resolve(root, file);
    const inside = relative(root, path);
    if (inside.startsWith("..") || isAbsolute(inside) || !existsSync(path)) continue;
    out.push([id, path.replaceAll("\\", "/")]);
  }
  return out;
}

function devAssetsPlugin(root: string, path: string): Plugin {
  return {
    name: "whippet-dev-assets",
    enforce: "pre",
    resolveId(source) {
      if (source === "/runtime/vite.js") return BROWSER_RUNTIME;
      if (source.startsWith("/client/page.js?")) return `${PAGE_ID}${source.slice(source.indexOf("?"))}`;
      return null;
    },
    load(id) {
      if (!id.startsWith(`${PAGE_ID}?`)) return null;
      return devPageSource(pageModules(id.slice(PAGE_ID.length + 1), root), path);
    },
  };
}

/**
 * Starts Vite's dev server for a Whippet project's browser code.
 *
 * @example
 * ```ts
 * const vite = await startViteDev({ root, path: "/_whippet" });
 * const response = (await vite.handle(request)) ?? (await proxyToApp(request));
 * ```
 */
export async function startViteDev(options: ViteDevOptions): Promise<ViteDev> {
  const { createServer } = await import("vite");
  const port = await freePort();
  const base = `${options.path}/vite/`;
  const server = await createServer({
    root: options.root,
    ...(options.config === undefined ? {} : { configFile: options.config }),
    base,
    appType: "custom",
    clearScreen: false,
    // Its own port, so its client's socket for hot updates connects straight to it.
    server: { host: "127.0.0.1", port, strictPort: true, ws: { host: "127.0.0.1", port, clientPort: port } },
    // `whippet dev` reloads the page after a template change, once the app has restarted (decision 0477).
    plugins: [whippetPlugin({ reload: false }), devAssetsPlugin(options.root, options.path)],
  });
  await server.listen();
  const origin = `http://127.0.0.1:${String(port)}`;
  const runtimeUrl = `${options.path}/runtime/vite.js`;
  return {
    async handle(request) {
      const url = new URL(request.url);
      const target = url.pathname === runtimeUrl ? `${base}runtime/vite.js` : url.pathname;
      if (target !== `${base}runtime/vite.js` && !url.pathname.startsWith(base)) return null;
      const response = await fetch(`${origin}${target}${url.search}`, { headers: request.headers });
      return new Response(response.body, { status: response.status, headers: response.headers });
    },
    close: () => server.close(),
  };
}
