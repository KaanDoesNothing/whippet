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
