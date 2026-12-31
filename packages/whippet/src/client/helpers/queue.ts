/**
 * The timing of `.undo` and `.queue` (decisions 0532 and 0536), read from a handler's modifiers by the helpers
 * script; the runtime only skips the two words when it reads key names.
 */

/** Without a time, `.undo` offers Undo for this long. */
export const DEFAULT_UNDO_MS = 5000;

const TIME = /^(\d+)(ms|s)$/;

/**
 * How long `.undo` waits, or `null` without it: `undo` is five seconds, `undo.8s` and `undo.1500ms` say how long.
 * The compiler joins a time to the modifier before it (decision 0013); a separate time token reads the same.
 *
 * @example
 * ```ts
 * undoMs(["prevent", "undo.8s"]); // 8000
 * undoMs(["prevent"]); // null
 * ```
 */
export function undoMs(modifiers: readonly string[]): number | null {
  const tokens = modifiers.flatMap((modifier) => modifier.split("."));
  const at = tokens.indexOf("undo");
  if (at === -1) return null;
  const match = TIME.exec(tokens[at + 1] ?? "");
  if (match === null) return DEFAULT_UNDO_MS;
  return Number(match[1]) * (match[2] === "s" ? 1000 : 1);
}

/**
 * How long a queued call waits for `online` before it is tried anyway, on attempt `attempt` (0 first): 2, 4, 8…
 * seconds up to one minute, since `online` can come late or not at all when only the server was away.
 *
 * @example
 * ```ts
 * queueDelay(0); // 2000
 * queueDelay(10); // 60000
 * ```
 */
export function queueDelay(attempt: number): number {
  return Math.min(60_000, 2000 * 2 ** attempt);
}

/**
 * Waits for the browser's `online` event, or `ms` milliseconds, whichever comes first.
 *
 * @example
 * ```ts
 * await whenOnline(2000);
 * ```
 */
export function whenOnline(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("online", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    window.addEventListener("online", done);
  });
}
