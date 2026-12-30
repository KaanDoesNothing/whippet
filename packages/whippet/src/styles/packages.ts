/**
 * Loads the optional style packages (`sass`, `less`, `postcss`, `@tailwindcss/postcss`) on demand
 * (decision 0153). They are peer dependencies of the project, so they are resolved from the project root first
 * and from Whippet's own folder second. A project that uses none of them installs nothing extra.
 */
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Thrown when a stylesheet needs a package that is not installed. The message names the package and the
 * command that installs it.
 *
 * @example
 * ```ts
 * try {
 *   await loadPackage("sass", root, "SCSS");
 * } catch (error) {
 *   if (error instanceof MissingPackageError) console.log(error.packageName); // "sass"
 * }
 * ```
 */
export class MissingPackageError extends Error {
  readonly packageName: string;

  constructor(packageName: string, purpose: string) {
    super(
      `${purpose} needs the \`${packageName}\` package, which is not installed. Run \`bun add -d ${packageName}\`.`,
    );
    this.name = "MissingPackageError";
    this.packageName = packageName;
  }
}

function resolveFrom(name: string, folder: string): string | null {
  try {
    return Bun.resolveSync(name, folder);
  } catch {
    return null;
  }
}

/**
 * Imports `name` as the project at `root` would, falling back to Whippet's own dependencies.
 *
 * @example
 * ```ts
 * const sass = await loadPackage("sass", "/repo/site", "SCSS");
 * ```
 */
export async function loadPackage(name: string, root: string, purpose: string): Promise<unknown> {
  // `Bun.resolveSync` looks in node_modules above the folder it is given, so a file name inside root is used.
  const path = resolveFrom(name, join(root, "package.json")) ?? resolveFrom(name, import.meta.dir);
  if (path === null) throw new MissingPackageError(name, purpose);
  const module: unknown = await import(pathToFileURL(path).href);
  return module;
}

/**
 * A property of an imported module, looking through a CommonJS `default` wrapper when the module has one.
 *
 * @example
 * ```ts
 * const compileString = member(await loadPackage("sass", root, "SCSS"), "compileString");
 * ```
 */
export function member(module: unknown, key: string): unknown {
  if (typeof module !== "object" || module === null) return undefined;
  const own: unknown = Reflect.get(module, key);
  if (own !== undefined) return own;
  const wrapped: unknown = Reflect.get(module, "default");
  return typeof wrapped === "object" && wrapped !== null ? Reflect.get(wrapped, key) : undefined;
}
