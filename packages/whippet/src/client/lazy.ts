/**
 * The loader of lazy chunks, shared by the runtime (decision 0612) and the navigation script (decision 0647).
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
export function lazy<T>(load: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | undefined;
  return () =>
    (loading ??= load().catch((error: unknown) => {
      loading = undefined;
      throw error;
    }));
}
