/**
 * The navigation script's lazy chunks (decision 0647): code most navigating pages never run, loaded the first time
 * a page needs it, as the runtime's chunks are (decision 0612). Each chunk imports nothing the script holds state
 * in. `bundleNavigationFiles` (`./server.ts`) bundles each one on its own and rewrites the imports below to
 * `./<hash>.js` next to the script's own file, so a strict `script-src 'self'` allows them.
 */
import { lazy } from "../lazy";

/**
 * The chunks by name. Keep one `name: lazy(() => import("./file"))` per line: the build reads them here.
 *
 * @example
 * ```ts
 * const { withViewTransition } = await chunks.transition();
 * ```
 */
export const chunks = {
  spa: lazy(() => import("./spa")),
  transition: lazy(() => import("./transition")),
  colorMode: lazy(() => import("./color-mode")),
  progress: lazy(() => import("./progress")),
  late: lazy(() => import("./late")),
  fields: lazy(() => import("./fields")),
};
