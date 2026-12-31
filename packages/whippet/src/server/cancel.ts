/**
 * Request cancellation (decision 0825): `ctx.signal`, an `AbortSignal` per request that aborts when the client goes
 * away, and, on a streamed page, when the stream is cancelled or the page is complete while loads still run. The
 * controller is made on first read, so a request that never reads the signal pays one small object and no listener.
 */

/** Why a request's signal aborted, as the message of its `AbortError` reason. */
export const CANCEL_REASONS = {
  /** The connection closed before the response was complete. */
  disconnected: "The client disconnected.",
  /** A streamed page's body was cancelled: whoever read it stopped. */
  stopped: "The client stopped reading the page.",
  /** A streamed page was sent whole while some of its loads were still running: nothing waits for them. */
  complete: "The page is complete.",
} as const;

/**
 * A key of {@link CANCEL_REASONS}.
 *
 * @example
 * ```ts
 * const why: CancelReason = "disconnected";
 * ```
 */
export type CancelReason = keyof typeof CANCEL_REASONS;

/** The cancellation of one request. */
interface State {
  /**
   * The request, whose own signal Bun aborts when the connection closes; `null` for a context without a request.
   * Its signal is read only when needed: Bun makes it on first read.
   */
  readonly request: Request | null;
  controller: AbortController | null;
  reason: unknown;
}

const states = new WeakMap<object, State>();

/** The reason a cancellation gives its signal: an `AbortError`, as `fetch` and `throwIfAborted` expect. */
function reasonOf(why: CancelReason): DOMException {
  return new DOMException(CANCEL_REASONS[why], "AbortError");
}

/**
 * The reason a request's own signal aborted with, translated: an in-process request (a page's `fetch` line) aborted
 * by the line's time limit keeps that `TimeoutError`; anything else means the client went away.
 */
function sourceReason(source: AbortSignal): unknown {
  const reason: unknown = source.reason;
  return reason instanceof DOMException && reason.name === "TimeoutError" ? reason : reasonOf("disconnected");
}

function settle(state: State, reason: unknown): void {
  if (state.reason !== undefined) return;
  state.reason = reason;
  state.controller?.abort(reason);
}

function signalOf(state: State): AbortSignal {
  if (state.controller !== null) return state.controller.signal;
  const controller = new AbortController();
  state.controller = controller;
  const source = state.request?.signal ?? null;
  if (state.reason === undefined && source !== null) {
    if (source.aborted) state.reason = sourceReason(source);
    else
      source.addEventListener(
        "abort",
        () => {
          settle(state, sourceReason(source));
        },
        { once: true },
      );
  }
  if (state.reason !== undefined) controller.abort(state.reason);
  return controller.signal;
}

/**
 * Gives `context` its `signal` field, made on first read and tied to `request`'s connection. A field named `signal`
 * that the app's `context` option returned wins, as for `log`. Without a request (a context made in a test), the
 * signal aborts only through {@link cancelRequest}.
 *
 * @example
 * ```ts
 * attachSignal(context, request);
 * context.signal.aborted; // false while the client waits
 * ```
 */
export function attachSignal(context: object, request: Request | null): void {
  const state: State = { request, controller: null, reason: undefined };
  states.set(context, state);
  if (Object.hasOwn(context, "signal")) return;
  Object.defineProperty(context, "signal", { get: () => signalOf(state), enumerable: false });
}

/**
 * Aborts a request's signal, once: later calls keep the first reason. Does nothing for a context without one.
 *
 * @example
 * ```ts
 * cancelRequest(context, "stopped");
 * ```
 */
export function cancelRequest(context: object, why: CancelReason): void {
  const state = states.get(context);
  if (state === undefined) return;
  // A body cancelled because the connection closed says so, not that the reader stopped.
  const source = state.request?.signal;
  settle(state, source?.aborted === true ? sourceReason(source) : reasonOf(why));
}

/**
 * Whether a request was cancelled: its client went away, or its streamed page was stopped or completed. Reads the
 * request's own signal without making the context's.
 *
 * @example
 * ```ts
 * if (isCancelled(context) && isCancellation(error)) return cancelledResponse();
 * ```
 */
export function isCancelled(context: object | undefined): boolean {
  const state = context === undefined ? undefined : states.get(context);
  if (state === undefined) return false;
  const source = state.reason === undefined ? state.request?.signal : undefined;
  if (source?.aborted === true) settle(state, sourceReason(source));
  return state.reason !== undefined;
}

/**
 * Whether an error comes from an abort: an `AbortError`, or an error caused by one (up to a few `cause` links). A
 * `TimeoutError` is a failure, not a cancellation.
 *
 * @example
 * ```ts
 * isCancellation(new DOMException("The client disconnected.", "AbortError")); // true
 * ```
 */
export function isCancellation(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 5; depth += 1) {
    if (typeof current !== "object" || current === null) return false;
    if (Reflect.get(current, "name") === "AbortError") return true;
    current = Reflect.get(current, "cause");
  }
  return false;
}

/**
 * Settles with `work`, or rejects with the signal's reason once it aborts, whichever comes first. `work` itself goes
 * on: use it for waits that cannot be stopped, such as a body read or a lock.
 *
 * @example
 * ```ts
 * const { done, value } = await within(signal, reader.read());
 * ```
 */
export async function within<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let stop = (): void => undefined;
  const aborted = new Promise<never>((_, reject) => {
    stop = () => {
      const reason: unknown = signal.reason;
      reject(reason instanceof Error ? reason : new Error(String(reason)));
    };
    signal.addEventListener("abort", stop, { once: true });
  });
  try {
    return await Promise.race([work, aborted]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

/**
 * The answer to a request whose client is gone: nobody reads it, so it is empty. 499 is the status proxies record
 * for a request the client closed; it never reaches a browser.
 *
 * @example
 * ```ts
 * return cancelledResponse();
 * ```
 */
export function cancelledResponse(): Response {
  return new Response(null, { status: 499, headers: { "cache-control": "no-store" } });
}
