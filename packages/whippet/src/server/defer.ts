/**
 * Deferred loads and `@await` blocks (decision 0740). `load posts = defer(slowPosts())` in `@route` starts the work
 * and hands the template a {@link Deferred} instead of waiting; `@await posts` renders it. When the page streams,
 * the block writes its `@pending` content at once and the real content follows later in the same response
 * (decision 0741); otherwise it waits, so prerendered and cached pages are complete.
 */
import { logger } from "../log/index";
import { latePayload } from "./fetch";
import { isCancellation } from "./cancel";
import { pageCancelled, streamRegistry } from "./head";

const DEFERRED: unique symbol = Symbol.for("whippet-lang.deferred");

/**
 * A value that is still loading, made by `defer()` in `@route`. Templates read it with `@await`.
 *
 * @example
 * ```ts
 * const posts: Deferred<Post[]> = defer(slowPosts());
 * ```
 */
export interface Deferred<T> {
  readonly [DEFERRED]: Promise<T>;
}

/**
 * Starts `value` without waiting for it, so the page can render and stream while it loads. A built-in of `@route`
 * (`load posts = defer(slowPosts())`); exported for hand-written `render()` calls. The promise's rejection is
 * handled here, so a page that fails before it renders never leaves an unhandled rejection behind.
 *
 * @example
 * ```ts
 * const posts = defer(db.posts.all());
 * ```
 */
export function defer<T>(value: T | PromiseLike<T>): Deferred<T> {
  const promise = Promise.resolve(value);
  promise.catch(() => undefined);
  return Object.freeze({ [DEFERRED]: promise });
}

/**
 * Whether a value was made by {@link defer}, also across duplicate copies of the runtime.
 *
 * @example
 * ```ts
 * isDeferred(defer(1)); // true
 * ```
 */
export function isDeferred(value: unknown): value is Deferred<unknown> {
  return typeof value === "object" && value !== null && DEFERRED in value;
}

/** The value behind a deferred load, or the value itself when it is a plain value or promise. */
function settle(value: unknown): Promise<unknown> {
  return isDeferred(value) ? value[DEFERRED] : Promise.resolve(value);
}

/** What an `@await` block without `@catch` shows when its load fails. Plain, so it fits any layout. */
export const DEFER_ERROR = '<p role="alert" data-w-defer-error>This part of the page could not be loaded.</p>';

/** A branch of an `@await` block, as compiled code passes it. */
type Branch<A extends unknown[]> = (...args: A) => Promise<string>;

/**
 * Logs a failed deferred load or a failed render of its content. Never throws. A load stopped through `ctx.signal`
 * because the visitor left is not a failure, so it is not logged (decision 0825).
 */
function report(error: unknown, cancelled: () => boolean): void {
  if (isCancellation(error) && cancelled()) return;
  logger().error("deferred content failed", { error });
}

/** The content of a block once its value has settled: `then`, else `@catch`, else {@link DEFER_ERROR}. */
async function settled(
  value: unknown,
  then: Branch<[unknown]>,
  caught: Branch<[unknown]> | null,
  streaming: boolean,
  cancelled: () => boolean,
): Promise<string> {
  let resolved: unknown;
  try {
    resolved = await settle(value);
  } catch (error) {
    if (caught !== null) return caught(error);
    report(error, cancelled);
    return DEFER_ERROR;
  }
  if (!streaming) return then(resolved);
  // Once the shell has gone out nothing can answer a 500, so a broken template shows the error message instead.
  try {
    return await then(resolved);
  } catch (error) {
    report(error, cancelled);
    return DEFER_ERROR;
  }
}

/**
 * Renders an `@await` block. Without a streaming page, or for a value that is neither deferred nor a promise, it
 * waits and returns
 * the content. On a streaming page it returns the `@pending` content between two markers and registers the content
 * to follow, which the page sends as a chunk when it is ready.
 *
 * @example
 * ```ts
 * $o += await $w.awaitBlock(posts, async (posts) => list(posts), async () => "<p>Loading…</p>", null);
 * ```
 */
export async function awaitBlock(
  value: unknown,
  then: Branch<[unknown]>,
  pending: Branch<[]> | null,
  caught: Branch<[unknown]> | null,
): Promise<string> {
  const registry = streamRegistry();
  const cancelled = pageCancelled();
  if (registry === null || !(isDeferred(value) || value instanceof Promise)) {
    return settled(value, then, caught, false, cancelled);
  }
  // `fetch` lines inside the content add to the page's payload after its tag was written; the chunk carries them.
  const id = registry.add(settled(value, then, caught, true, cancelled), latePayload);
  const fallback = pending === null ? "" : await pending();
  return `<!--w:d:${id}-->${fallback}<!--/w:d:${id}-->`;
}
