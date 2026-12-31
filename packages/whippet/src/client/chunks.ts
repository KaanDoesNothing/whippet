/**
 * The runtime's lazy chunks (decision 0612): code that only some pages need, loaded the first time a page uses it
 * instead of with every live page. The core runtime (decision 0613) imports this file; each entry below is one
 * chunk, a module that imports nothing the core holds state in, so the two never keep two copies of anything.
 *
 * From source (tests, Vite) these are plain dynamic imports. The runtime's `Bun.build` (`./asset.ts`) bundles each
 * chunk on its own, names it by a hash of its content and rewrites the imports below to `./<hash>.js` next to
 * the runtime's own file, so the loader needs no configuration and a strict `script-src 'self'` allows it.
 */

/**
 * Wraps a dynamic import so it runs once: every caller gets the same promise, in the order they asked. A load
 * that failed (offline) is tried again on the next call.
 *
 * @example
 * ```ts
 * const notice = lazy(() => import("./notice"));
 * void notice().then((module) => module.hideNotice());
 * ```
 */
function lazy<T>(load: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | undefined;
  return () =>
    (loading ??= load().catch((error: unknown) => {
      loading = undefined;
      throw error;
    }));
}

/**
 * The chunks by name. Keep one `name: lazy(() => import("./file"))` per line: the runtime build reads them here.
 *
 * @example
 * ```ts
 * void chunks.upload().then((module) => module.uploadFile(input, endpoint));
 * ```
 */
export const chunks = {
  dialog: lazy(() => import("./dialog-modal")),
  notice: lazy(() => import("./notice")),
  view: lazy(() => import("./view")),
  upload: lazy(() => import("./upload")),
  colorMode: lazy(() => import("./color-mode-store")),
  clock: lazy(() => import("./clock-store")),
};

/**
 * Loads a chunk and runs `use` with it; a chunk that cannot load is reported, as a runtime failure is.
 *
 * @example
 * ```ts
 * withChunk(chunks.notice, (module) => module.showNotice({ message }));
 * ```
 */
export function withChunk<T>(chunk: () => Promise<T>, use: (module: T) => void): void {
  chunk().then(use, (error: unknown) => {
    console.error("[whippet] part of the runtime did not load:", error);
  });
}
