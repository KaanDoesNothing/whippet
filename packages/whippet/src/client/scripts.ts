/**
 * The browser scripts a build writes (decision 0476): the runtime, the push script, the navigation script and the
 * pages' client bundles. `Bun.build` makes them by default; with `vite` in the config `whippet build` makes them
 * with `vite build` instead. Both return one minified ES module per script, so the pages link the same files.
 */
import { bundleClient, type ClientSource } from "./bundle";
import { bundleRuntime, bundleRuntimeFiles, type RuntimeFiles } from "./asset";
import { bundleNavigation, bundleNavigationFiles } from "./navigate/server";
import { bundlePush } from "../realtime/push-asset";

/**
 * What makes the browser scripts of a build.
 *
 * @example
 * ```ts
 * const scripts: BrowserScripts = bunScripts;
 * await Bun.write(join(out, RUNTIME_FILE), await scripts.runtime());
 * ```
 */
export interface BrowserScripts {
  /** The browser runtime (decision 0360). */
  readonly runtime: () => Promise<string>;
  /** The runtime's core and its lazy chunks (decision 0612), when these scripts split it; else `runtime` is all of it. */
  readonly runtimeFiles?: () => Promise<RuntimeFiles>;
  /** The push script (decision 0424). */
  readonly push: () => Promise<string>;
  /** The navigation script (decision 0311). */
  readonly navigation: () => Promise<string>;
  /** The navigation script and its lazy chunks (decision 0647), when these scripts split it. */
  readonly navigationFiles?: () => Promise<RuntimeFiles>;
  /** One page's client bundle, importing the runtime from `runtimeImport` (decision 0271). */
  readonly client: (sources: readonly ClientSource[], runtimeImport: string) => Promise<string>;
}

/**
 * The browser scripts made with `Bun.build`, the default.
 *
 * @example
 * ```ts
 * const code = await bunScripts.runtime();
 * ```
 */
export const bunScripts: BrowserScripts = {
  runtime: bundleRuntime,
  runtimeFiles: bundleRuntimeFiles,
  push: bundlePush,
  navigation: bundleNavigation,
  navigationFiles: bundleNavigationFiles,
  client: bundleClient,
};
