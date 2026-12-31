/**
 * The app's half of Vite in `whippet dev` (decision 0477): with `vite` in the config, pages link the runtime and
 * their client modules from the Vite dev server that `whippet dev` runs (`vite/dev.ts`) instead of `Bun.build`
 * bundles. Only under `whippet dev`, which sets {@link VITE_DEV_ENV}; any other server keeps the Bun bundles.
 * Nothing here imports Vite.
 */
import { relative } from "node:path";
import type { RuntimeAsset } from "../client/asset";
import { clientSources, reachableIds, type ClientAsset, type ClientSources } from "../client/bundle";
import { viteConfigFile } from "./option";

/** Set to `1` by `whippet dev`, which serves Vite's files to the app's pages. */
export const VITE_DEV_ENV = "WHIPPET_VITE_DEV";

/**
 * Whether pages link their scripts from Vite's dev server: `vite` is on, not in production, under `whippet dev`.
 *
 * @example
 * ```ts
 * if (usesViteDev(options.vite, production)) runtime = viteRuntime(runtime, path);
 * ```
 */
export function usesViteDev(option: unknown, production: boolean): boolean {
  return !production && viteConfigFile(option) !== null && Bun.env[VITE_DEV_ENV] === "1";
}

const viteClientTag = (path: string): string => `<script type="module" src="${path}/vite/@vite/client"></script>`;

/**
 * The runtime asset with its script served by Vite at `<path>/runtime/vite.js`.
 *
 * @example
 * ```ts
 * const runtime = viteRuntime(createRuntimeAsset({ root, production, path }), path);
 * ```
 */
export function viteRuntime(runtime: RuntimeAsset, path: string): RuntimeAsset {
  const url = `${path}/runtime/vite.js`;
  return {
    ...runtime,
    url: () => Promise.resolve(url),
    script: () => Promise.resolve(`${viteClientTag(path)}<script type="module" src="${url}"></script>`),
  };
}

/**
 * The client asset with each page's client modules served by Vite: one module that imports them by file.
 *
 * @example
 * ```ts
 * const client = viteClient(createClientAsset({ root, production, path, runtime: runtime.url }), path, root);
 * ```
 */
export function viteClient(
  client: ClientAsset,
  path: string,
  root: string,
  sources: ClientSources = clientSources(),
): ClientAsset {
  return {
    ...client,
    script(roots) {
      const params = new URLSearchParams();
      for (const id of [...reachableIds(roots)].sort()) {
        const source = sources.get(id);
        if (source !== undefined) params.append("m", `${id}=${relative(root, source.file).replaceAll("\\", "/")}`);
      }
      if (params.size === 0) return Promise.resolve("");
      const src = `${path}/vite/client/page.js?${params.toString()}`.replaceAll("&", "&amp;");
      return Promise.resolve(`${viteClientTag(path)}<script type="module" src="${src}"></script>`);
    },
  };
}
