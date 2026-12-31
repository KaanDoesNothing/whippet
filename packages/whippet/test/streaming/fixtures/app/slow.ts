/** Loads for the streaming fixture: a value after a delay, and a load that fails after one. */

/** Resolves with `value` after `ms` milliseconds. */
export function slow<T>(value: T, ms: number): Promise<T> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(value);
    }, ms);
  });
}

/** Rejects after `ms` milliseconds. */
export function failing(ms: number): Promise<string> {
  return new Promise((_, reject) => {
    setTimeout(() => {
      reject(new Error("the slow service is down"));
    }, ms);
  });
}

let renders = 0;

/** A number that goes up on every call, so a fresh render never matches a cached one (a clock can repeat). */
export function renderCount(): number {
  renders += 1;
  return renders;
}
