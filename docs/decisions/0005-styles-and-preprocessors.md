# 0005: Styles, SCSS and other preprocessors

**Status:** partly accepted, 2026-12-30. Part of the framework scope in [0004](0004-full-framework-scope.md).

**Decided:** component styles use the `@style` section (question 1). From milestone 1 the parser accepts it in
the section order below and reports WHIP9001 when compiling it; preprocessing and scoping arrive later.
Questions 2 and 3 are still open.

## Request

Support SCSS and similar stylesheet languages.

## Proposal

### 1. Stylesheet files

`import "./styles/app.scss"` from `server.ts`, a layout or a page puts the stylesheet in the page's `<head>`
through `@whippetHead`, with a content-hashed URL in production. Bun's bundler already handles plain CSS:
`@import`, nesting, minification and CSS modules (`*.module.css`). Whippet only adds the preprocessors:

| Language | Package | Installed by |
|---|---|---|
| SCSS and Sass | `sass` (Dart Sass 2.x, pure JavaScript) | the project, when used |
| Less | `less` 4 | the project, when used |
| PostCSS | the project's `postcss.config.*` | the project, when used |
| Tailwind | first-party integration, see 0004 | `tailwind: true` |

Preprocessors are **optional peer dependencies**. Whippet loads one only when a file needs it, and reports a
clear error naming the package to install otherwise. A project that uses none of them installs nothing extra.
Stylus is left out: it is barely maintained.

### 2. Styles inside a component

A new optional `@style` section, last among the sections and before the markup:

```pug
@style scss scoped
  .card
    padding: 1rem
    &:hover { outline: 1px solid var(--accent) }

.card
  h2 {title}
```

- The language is `css` (default), `scss`, `sass` or `less`.
- `scoped` rewrites the selectors so they match only this component's elements, using a per-component
  attribute such as `data-w-3f9a`. Without `scoped`, styles are global.
- Styles are extracted at build time, deduplicated, and served as one stylesheet per page. Nothing is injected
  at runtime, so the page still ships no JavaScript.
- Styles may not contain `{expr}` interpolation. Dynamic values go through `style:prop={...}` or CSS custom
  properties, which keeps escaping simple and prevents CSS injection (security requirement: no dynamic values
  in `style`).
- Errors from the preprocessor are mapped back to the `.whip` line and column.

### 3. Language impact

`@style` is a new section, so the brief's section order becomes `@import`, `@props`, `@route` (0004), `@server`,
`@client`, `@style`, markup. Changing the order later would break files, so it needs agreement now.

## Questions for review

1. Is `@style lang scoped` the right syntax, or should component styles live only in separate files?
2. Should `scoped` be the default, as in Vue, or opt-in, as proposed?
3. Should this ship with the framework core (milestone 3) or with Markdown and Tailwind (milestone 4)?
