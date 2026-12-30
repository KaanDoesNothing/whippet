/**
 * PostCSS through the project's own `postcss.config.*` (decision 0153). When the project has a config file, every
 * stylesheet runs through its plugins after Sass or Less and before scoping; without one, PostCSS is never
 * loaded.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { loadPackage, member } from "./packages";
import { StyleError } from "./preprocess";

/** Config file names, in the order they are looked for. */
export const POSTCSS_CONFIGS = [
  "postcss.config.ts",
  "postcss.config.mts",
  "postcss.config.js",
  "postcss.config.mjs",
  "postcss.config.cjs",
] as const;

/** Runs CSS through the configured plugins. */
export type PostcssRun = (css: string, file: string) => Promise<string>;

const configs = new Map<string, Promise<PostcssRun | null>>();

/** The plugins of a config: an array of plugins, or an object of package names and their options. */
async function plugins(config: unknown, root: string): Promise<unknown[]> {
  const list = member(config, "plugins");
  if (list === undefined) return [];
  // Array.isArray narrows to `any[]`; the plugins are opaque values handed to PostCSS, so `unknown[]` is honest.
  if (Array.isArray(list)) return list.filter((plugin: unknown) => plugin !== false && plugin !== null) as unknown[];
  if (typeof list !== "object" || list === null) throw new TypeError("`plugins` must be an array or an object.");
  const loaded: unknown[] = [];
  for (const [name, options] of Object.entries(list)) {
    if (options === false) continue;
    const module = await loadPackage(name, root, "postcss.config");
    const plugin = member(module, "default") ?? module;
    loaded.push(typeof plugin === "function" ? Reflect.apply(plugin, undefined, [options ?? {}]) : plugin);
  }
  return loaded;
}

/**
 * A function that runs `postcss(plugins)` over CSS and maps a syntax error to its line and column.
 *
 * @example
 * ```ts
 * const run = await postcssRunner([autoprefixer()], "/app");
 * await run("a { display: flex }", "/app/theme.css");
 * ```
 */
export async function postcssRunner(list: readonly unknown[], root: string): Promise<PostcssRun> {
  const postcss = await loadPackage("postcss", root, "PostCSS");
  const create = member(postcss, "default") ?? postcss;
  if (typeof create !== "function") throw new TypeError("The `postcss` package exports no function.");
  const processor: unknown = Reflect.apply(create, undefined, [[...list]]);
  const process = member(processor, "process");
  if (typeof process !== "function") throw new TypeError("PostCSS returned no processor.");
  return async (css, file) => {
    try {
      // `process` returns a lazy result, a thenable that runs the plugins when awaited.
      const result: unknown = await Reflect.apply(process, processor, [css, { from: file }]);
      const out = member(result, "css");
      return typeof out === "string" ? out : "";
    } catch (error) {
      // A CssSyntaxError has `reason`, 1-based `line` and `column`, and the `file` it happened in.
      const reason = member(error, "reason");
      const line = member(error, "line");
      const column = member(error, "column");
      const where = member(error, "file");
      throw new StyleError(
        typeof reason === "string" ? reason : error instanceof Error ? error.message : String(error),
        typeof where === "string" ? where : file,
        typeof line === "number" ? line : null,
        typeof column === "number" ? column : null,
      );
    }
  };
}

async function load(root: string): Promise<PostcssRun | null> {
  const name = POSTCSS_CONFIGS.find((file) => existsSync(join(root, file)));
  if (name === undefined) return null;
  const module: unknown = await import(pathToFileURL(join(root, name)).href);
  let config: unknown = member(module, "default") ?? module;
  // postcss-load-config also accepts a function of the context; Whippet passes the environment only.
  if (typeof config === "function") config = await Reflect.apply(config, undefined, [{ env: Bun.env.NODE_ENV }]);
  return postcssRunner(await plugins(config, root), root);
}

/**
 * The project's PostCSS, or `null` when it has no `postcss.config.*`. Loaded once per root and process.
 *
 * @example
 * ```ts
 * const run = await projectPostcss("/app");
 * const css = run === null ? source : await run(source, file);
 * ```
 */
export function projectPostcss(root: string): Promise<PostcssRun | null> {
  let found = configs.get(root);
  if (found === undefined) {
    found = load(root);
    configs.set(root, found);
  }
  return found;
}
