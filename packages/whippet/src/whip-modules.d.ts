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
  /** Words of prose, not counting code blocks (decision 0880). */
  export const words: number;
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

/**
 * An imported image (decision 0370): its content-hashed URL, type, intrinsic size and resized copies. Pass it to
 * `image()` from `whippet-lang/image` for a responsive `<img>`.
 *
 * @example
 * ```ts
 * import hero from "./hero.jpg"; // in a .whip file: @import hero from "./hero.jpg"
 * hero.src; // "/_whippet/assets/hero.3f9a0c1d2e4b5a6c.jpg"
 * ```
 */
declare module "*.png" {
  const image: import("./assets/value").ImageAsset;
  export default image;
}
/** See `*.png`. */
declare module "*.jpg" {
  const image: import("./assets/value").ImageAsset;
  export default image;
}
/** See `*.png`. */
declare module "*.jpeg" {
  const image: import("./assets/value").ImageAsset;
  export default image;
}
/** See `*.png`. */
declare module "*.webp" {
  const image: import("./assets/value").ImageAsset;
  export default image;
}
/** See `*.png`. */
declare module "*.avif" {
  const image: import("./assets/value").ImageAsset;
  export default image;
}
/** See `*.png`. */
declare module "*.gif" {
  const image: import("./assets/value").ImageAsset;
  export default image;
}
/** See `*.png`. */
declare module "*.svg" {
  const image: import("./assets/value").ImageAsset;
  export default image;
}

/**
 * An imported file that is not read as an image (decision 0370): its content-hashed URL and type.
 *
 * @example
 * ```ts
 * import inter from "./inter.woff2";
 * inter.src; // "/_whippet/assets/inter.3f9a0c1d2e4b5a6c.woff2"
 * ```
 */
declare module "*.woff2" {
  const file: import("./assets/value").Asset;
  export default file;
}
/** See `*.woff2`. */
declare module "*.woff" {
  const file: import("./assets/value").Asset;
  export default file;
}
/** See `*.woff2`. */
declare module "*.ico" {
  const file: import("./assets/value").Asset;
  export default file;
}
