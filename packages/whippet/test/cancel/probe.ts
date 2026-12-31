/** Work for the cancellation tests that waits, and records whether its signal stopped it and why. */

/** What each piece of work did, in order: `start name`, `abort name: reason`, `done name`. */
export const events: string[] = [];

/**
 * Resolves with `name` after `ms`, unless `signal` aborts first: then it records the reason and rejects with it,
 * as `fetch` does.
 */
export function waitFor(signal: AbortSignal, name: string, ms: number): Promise<string> {
  events.push(`start ${name}`);
  return new Promise((resolve, reject) => {
    const stop = (): void => {
      clearTimeout(timer);
      const reason: unknown = signal.reason;
      events.push(`abort ${name}: ${reason instanceof Error ? `${reason.name} ${reason.message}` : String(reason)}`);
      reject(reason instanceof Error ? reason : new Error(String(reason)));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      events.push(`done ${name}`);
      resolve(name);
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}

/** Resolves once `events` has an entry starting with `prefix`, or rejects after `ms`. */
export async function seen(prefix: string, ms = 3000): Promise<string> {
  const until = performance.now() + ms;
  for (;;) {
    const found = events.find((event) => event.startsWith(prefix));
    if (found !== undefined) return found;
    if (performance.now() > until)
      throw new Error(`No event "${prefix}" within ${String(ms)} ms: ${events.join(", ")}`);
    await Bun.sleep(10);
  }
}
