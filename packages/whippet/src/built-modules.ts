/**
 * The modules a `whippet build` bundle holds, by absolute path, for code that would otherwise compile a file at
 * runtime. Content collections read a Markdown file's frontmatter, headings and word count from its bundled module
 * (decision 0880), so a built server never loads the compiler or `oxc-parser` for them.
 */
import { resolve } from "node:path";

const modules = new Map<string, Readonly<Record<string, unknown>>>();

/**
 * Records the bundle's modules; the built server calls it before the app is created.
 *
 * @example
 * ```ts
 * recordBuiltModules(new Map([["/srv/dist/app/content/blog/hello.md", { frontmatter: {}, headings: [], words: 3 }]]));
 * ```
 */
export function recordBuiltModules(byPath: ReadonlyMap<string, Readonly<Record<string, unknown>>>): void {
  for (const [path, module] of byPath) modules.set(resolve(path), module);
}

/**
 * The bundled module of the file at `path`, or `undefined` when the app does not run from a build or the file is
 * not in its bundle.
 *
 * @example
 * ```ts
 * builtModule("/srv/dist/app/content/blog/hello.md")?.words; // 3
 * ```
 */
export function builtModule(path: string): Readonly<Record<string, unknown>> | undefined {
  return modules.get(resolve(path));
}
