/**
 * Whether this process is draining (decision 0709): set when graceful shutdown begins, so the readiness check
 * answers `503` on the connections still open while requests in flight finish. Kept on `globalThis`, so the CLI's
 * and the app's copies of this module agree.
 */

const DRAINING = Symbol.for("whippet.draining");

/**
 * Marks the process as draining: the readiness check fails from now on.
 *
 * @example
 * ```ts
 * markDraining();
 * await app.stop(false);
 * ```
 */
export function markDraining(draining = true): void {
  Reflect.set(globalThis, DRAINING, draining);
}

/**
 * Whether graceful shutdown has begun in this process.
 *
 * @example
 * ```ts
 * if (isDraining()) return notReady();
 * ```
 */
export function isDraining(): boolean {
  return Reflect.get(globalThis, DRAINING) === true;
}
