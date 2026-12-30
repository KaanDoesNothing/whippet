/**
 * The Tailwind CSS integration (decision 0154): `tailwind: true` in the config builds Tailwind 4 through its
 * official PostCSS plugin, scanning the project's templates and Markdown, and adds the result to every page.
 */
import { join, resolve } from "node:path";
import { loadPackage, member } from "./packages";
import { postcssRunner } from "./postcss";

/**
 * The `tailwind` option: `true` for the default input (`@import "tailwindcss";`), or the project's own input file,
 * which starts with `@import "tailwindcss";` and may add `@theme`, `@source` and custom CSS.
 *
 * @example
 * ```ts
 * const option: TailwindOption = { input: "app/tailwind.css" };
 * ```
 */
export type TailwindOption = boolean | { readonly input?: string };

/** The default input: Tailwind with automatic source detection from the project root. */
const DEFAULT_INPUT = '@import "tailwindcss";\n';

/**
 * Builds the Tailwind stylesheet of the project at `root`. Tailwind scans every text file of the project that git
 * does not ignore, `.whip` and `.md` files included; `node_modules` and CSS files are skipped. Needs `tailwindcss`,
 * `@tailwindcss/postcss` and `postcss` installed in the project.
 *
 * @example
 * ```ts
 * const css = await buildTailwind("/repo/site", true);
 * ```
 */
export async function buildTailwind(root: string, option: Exclude<TailwindOption, false>): Promise<string> {
  const input = option === true ? undefined : option.input;
  const file = input === undefined ? join(root, "whippet-tailwind.css") : resolve(root, input);
  const source = input === undefined ? DEFAULT_INPUT : await Bun.file(file).text();
  const tailwind = await loadPackage("@tailwindcss/postcss", root, "tailwind: true");
  const create = member(tailwind, "default") ?? tailwind;
  if (typeof create !== "function") throw new TypeError("The `@tailwindcss/postcss` package exports no function.");
  // `base` is where automatic source detection starts; Tailwind's default is the working directory.
  const plugin: unknown = Reflect.apply(create, undefined, [{ base: root }]);
  const run = await postcssRunner([plugin], root);
  return (await run(source, file)).trim();
}
