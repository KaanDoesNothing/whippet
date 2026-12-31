/**
 * Stops `whippet()` from silently ignoring `modules` and `extends` (decision 0430): they are applied by
 * `loadConfig` and `createApp`, not by the plugin itself.
 */

/**
 * Throws when plugin options still hold `modules` or `extends`.
 *
 * @example
 * ```ts
 * checkResolved({ secret, modules: [analytics] }); // throws: use createApp
 * ```
 */
export function checkResolved(options: object): void {
  for (const key of ["modules", "extends"]) {
    const value: unknown = Reflect.get(options, key);
    if (value === undefined || (Array.isArray(value) && value.length === 0)) continue;
    throw new TypeError(
      `whippet: ${key}: the whippet() plugin does not apply ${key} itself. ` +
        "Create the app with createApp(await loadConfig(root), { root }) from whippet-lang/app, or run whippet dev.",
    );
  }
}
