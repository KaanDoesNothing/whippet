/**
 * Lets TypeScript accept `import Login from "./Login.whip"`. Every `.whip` module default-exports a
 * {@link Component} with open props. For exact props per file, run `whippet types` and add
 * `"allowArbitraryExtensions": true` and `"rootDirs": [".", ".whippet/types"]` to `tsconfig.json`: the generated
 * `Login.d.whip.ts` then wins over this wildcard (decision 0051).
 *
 * Referenced from `index.ts`, so importing anything from `whippet-lang` brings this declaration along.
 *
 * @example
 * ```ts
 * import Login from "./views/Login.whip";
 * render(Login, { error: null });
 * ```
 */
declare module "*.whip" {
  const component: import("./index").Component<import("./index").UnknownProps>;
  export default component;
}

/**
 * A compiled `.md` file (decisions 0140 and 0160): a component without props, its frontmatter (without `imports`)
 * and its headings with their ids.
 *
 * @example
 * ```ts
 * import About, { frontmatter, headings } from "./content/about.md";
 * ```
 */
declare module "*.md" {
  const component: import("./index").Component<Record<string, never>>;
  export default component;
  export const frontmatter: Readonly<Record<string, unknown>>;
  export const headings: readonly { readonly depth: number; readonly text: string; readonly id: string }[];
}

/**
 * A stylesheet imported from a template (decision 0151): `@import "./theme.scss"` puts it in the head of every page
 * that renders the template. The default export is the compiled stylesheet; templates never need to use it.
 *
 * @example
 * ```ts
 * import theme from "./theme.css"; // in a .whip file: @import "./theme.css"
 * ```
 */
declare module "*.css" {
  const sheet: import("./server/styles").Stylesheet;
  export default sheet;
}
/** See `*.css`. */
declare module "*.scss" {
  const sheet: import("./server/styles").Stylesheet;
  export default sheet;
}
/** See `*.css`. */
declare module "*.sass" {
  const sheet: import("./server/styles").Stylesheet;
  export default sheet;
}
/** See `*.css`. */
declare module "*.less" {
  const sheet: import("./server/styles").Stylesheet;
  export default sheet;
}
