/**
 * The targets of `whippet build --compile --target <t>` (decision 0300), apart from the compile step so that
 * argument parsing does not load the bundler.
 */

/**
 * The `--target` values `whippet build --compile` accepts: Bun's cross-compilation targets.
 *
 * @example
 * ```ts
 * COMPILE_TARGETS.includes("bun-linux-x64"); // true
 * ```
 */
export const COMPILE_TARGETS: readonly Bun.Build.CompileTarget[] = [
  "bun-linux-x64",
  "bun-linux-arm64",
  "bun-linux-x64-musl",
  "bun-linux-arm64-musl",
  "bun-windows-x64",
  "bun-windows-arm64",
  "bun-darwin-x64",
  "bun-darwin-arm64",
];

/**
 * Checks a `--target` value.
 *
 * @example
 * ```ts
 * isCompileTarget("bun-linux-x64"); // true
 * isCompileTarget("linux"); // false
 * ```
 */
export function isCompileTarget(value: string): value is Bun.Build.CompileTarget {
  return COMPILE_TARGETS.some((target) => target === value);
}
