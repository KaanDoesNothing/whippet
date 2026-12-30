# 0151: Styles in compiled modules and stylesheet imports

**Status:** accepted, 2026-12-30. Extends the module shape of [0003](0003-compiled-module-shape.md) and settles
"stylesheet files" from [0005](0005-styles-and-preprocessors.md).

## Module shape

A component whose file has a non-empty `@style`, or imports a `.whip`, `.md`, `.css`, `.scss`, `.sass` or `.less`
file, gets a `styles` field:

```ts
import "./theme.css";
import Card from "./Card.whip";
import * as $u0 from "./theme.css";
import * as $u1 from "./Card.whip";

export default $w.component<$Props>({
  name: "Page",
  id: "app/pages/index",
  styles: { css: ".grid[data-w-0k3x9ab] { gap: 1rem }", uses: () => [$u0.default, $u1.default] },
  async render($props, $ctx) { ... },
});
```

- `css` is the final, scoped CSS (or `null`); `uses` lists the default exports of the style-carrying imports in
  source order. It is a function because imports can be cyclic, and it is only called when a page is rendered.
- The extra namespace imports keep the user's own import statements untouched (they may import named exports,
  or nothing). Type-only imports are skipped.
- Files with neither get no field, so their output is unchanged.

## Stylesheet imports

`@import "./theme.scss"` in a `.whip` (or `.md`) file is a normal import. The loader claims stylesheet specifiers
**whose importer is a template**, compiles the file (Sass or Less by extension, then PostCSS, then a check with the
global walk of 0150) and returns `export default stylesheet(id, css)`, `id` being the project-relative path. The
template's `uses` picks it up. Plain `@import` inside a `.css` file is WHIP3006 (use Sass's `@use`, or import each
file from the template).

**Imports from TypeScript files are left to Bun.** 0005 mentioned `import "./app.scss"` in `server.ts`; a side-effect
import in a `.ts` file cannot say which pages it belongs to, and claiming every stylesheet import would break apps
that bundle CSS with Bun themselves. The guide says to import global stylesheets from the root layout instead.

`whip-modules.d.ts` declares `*.css`, `*.scss`, `*.sass` and `*.less` with a `Stylesheet` default export, so
`whippet check` (TypeScript 6 checks side-effect imports) accepts them. The declaration also applies to `.ts`
importers, where Bun's own loader decides the value; nothing in a `.ts` file needs it.

## A page's styles come from imports, not from what rendered

The styles of a page are everything reachable through `uses` from its layouts and the page, not the components a
request happened to render. A page then always gets the same stylesheet, which a build can extract and a browser
can cache; including a conditionally rendered component's scoped styles costs bytes, never correctness.

**Gap:** a component reached only through TypeScript (passed as a prop, re-exported from a `.ts` module) is not
found. The guide says so.
