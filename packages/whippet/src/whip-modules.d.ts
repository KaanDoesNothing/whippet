/**
 * Lets TypeScript accept `import Login from "./Login.whip"`. Every `.whip` module default-exports a
 * {@link Component}. Exact props types per file arrive with `whippet check` in milestone 2; until then the
 * props are an open record.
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
