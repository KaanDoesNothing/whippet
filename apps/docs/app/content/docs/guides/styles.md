---
title: Styles
description: Scoped @style sections, global styles, SCSS, Sass, Less, PostCSS, stylesheet imports and Tailwind CSS.
imports:
  Callout: ../../../components/Callout.whip
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

A component can carry its own styles in a `@style` section, the last section before the markup. They are scoped to the component by default, compiled when the template compiles, and written into the page head through `@whippetHead`. Pages still ship no JavaScript: nothing is injected at runtime.

::Sample(name="styles/Card")

## How it works

### Scoped styles

Every element the component writes gets an attribute named after the component, such as `data-w-0k3x9ab`, and every selector in the section is rewritten to require it. `.card h2` becomes `.card[data-w-…] h2[data-w-…]`, so the rules match this component's elements and nothing else on the page:

::Output(name="styles/Card")

The rules, as in Svelte:

- Every compound selector gets the attribute, before its pseudo-classes and pseudo-elements: `a:hover::after` becomes `a[data-w-…]:hover::after`.
- Elements written in this file are this component's, including content it passes to another component as `@children` or a slot, and the elements of its local `@component`s.
- A child component's elements belong to the child, its root element included. To style them from outside, pass a class or a CSS custom property, or use `:global(...)`.
- `:global(.x)` is written out as `.x` without the attribute. `.card :global(a)` styles every link inside the card, from any component.
- `:root`, `html` and `body` are left as they are, and those elements never get the attribute: there is one of each per page.
- Rules nested with CSS nesting are scoped too, and a selector with `&` refers to its already scoped parent.
- `@keyframes` names get the component's suffix, and the `animation` and `animation-name` declarations of the same section follow them, so two components can both have an `appear` animation.
- `@media`, `@supports`, `@container` and `@layer` blocks are scoped inside; `@font-face`, `@page` and `@property` are copied as written.

Writing `@style scoped` is an error whose suggestion is to remove it: scoping is the default.

### Global styles

`@style global` turns scoping off for the section: its rules apply to the whole page, like a stylesheet file. A layout is the usual place for them:

::Sample(name="styles/Layout")

Global styles apply on every page that renders the component, so keep them in layouts or in imported stylesheets, where they are easy to find.

### SCSS, Sass and Less

Name the language after `@style`: `css` (the default), `scss`, `sass` (the indented syntax) or `less`, then `global` if wanted. Relative `@use` and `@import` inside the section resolve next to the template.

::Snippet(file="styles/scss.txt")

::Snippet(file="styles/less.txt")

The preprocessors are optional: Whippet loads one only when a file needs it, from your project, and a project that writes plain CSS installs nothing extra. A missing package is [WHIP3007](/errors/whip3007), which names it:

::Snippet(file="styles/install.sh")

A preprocessor's error is [WHIP3006](/errors/whip3006) at the line and column of the template it names, with the code frame of the template, not of a temporary file.

### PostCSS

When the project has a `postcss.config.ts` (or `.js`, `.mjs`, `.cjs`), every `@style` section and every imported stylesheet runs through its plugins after Sass or Less and before scoping. Plugins may be listed as an array or as an object of package names and options:

::Snippet(file="styles/postcss.config.ts")

### Stylesheet files

A template imports a stylesheet file like any module. `.css`, `.scss`, `.sass` and `.less` files are compiled by the same loader and added, unscoped, to the head of every page that renders the template. In the layout above, `@import "./theme.css"` puts the theme on every page under it.

A stylesheet is added once per page however many components import it, before the styles of the component that imports it, so a component can override a theme. Plain `@import` inside a stylesheet is not supported: import each file from the template, or use Sass's `@use`.

Stylesheets imported from TypeScript files, such as `app/server.ts`, are left to Bun and never reach a page. Import them from the root layout instead.

### How styles reach the page

`@whippetHead` in the layout's `head` is where styles go. A page's styles are those of its layouts, outermost first, then the page, each preceded by everything it imports: components, through their own imports, and stylesheet files. Each appears once. The list comes from the imports, not from what a request happened to render, so a page always gets the same stylesheet.

- In development (`whippet dev`, or any server without a build) they are written inline, in one `<style>` element.
- `whippet build` extracts each page's styles into a file named after a hash of its content, under `dist/_whippet/styles/`, with a manifest. The production server then writes a `<link rel="stylesheet">` and serves the file with a one-year immutable cache. Pages that share all their styles share one file.

A page without `@whippetHead` gets no styles. A route that calls `render()` itself gets its component's and its layout's styles inline, in production too, because a build only knows the file routes.

### Tailwind CSS

Set `tailwind: true` in `whippet.config.ts` and install Tailwind 4 with its PostCSS plugin:

::Snippet(file="styles/whippet.config.ts")

Whippet builds Tailwind through its official PostCSS plugin, starting from `@import "tailwindcss";`. Tailwind's automatic source detection scans the project folder for class names: `.whip` and `.md` files are plain text to it, so classes in templates and Markdown are found, while `node_modules`, files ignored by git and CSS files are skipped. The result comes first in every page's styles, so component styles can override utilities. In development it is built once per server start, which `whippet dev` does after every change; `whippet build` writes it as its own hashed file, shared by every page.

With `tailwind: { input: "app/tailwind.css" }`, your own file is the input. It starts with `@import "tailwindcss";` and can add `@theme`, `@source`, `@custom-variant` and plain CSS.

## Options

| Option | Where | Example |
| --- | --- | --- |
| `@style` language: `css`, `scss`, `sass` or `less` | the section line | `@style scss` |
| `global` | the section line | `@style global`, `@style scss global` |
| `tailwind` | `whippet.config.ts` | `true`, or `{ input: "app/tailwind.css" }` |
| `postcss.config.ts` | the project root | `{ plugins: { autoprefixer: {} } }` |

## Security

### No dynamic values

A `@style` section cannot interpolate: `color: {accent}` is [WHIP4002](/errors/whip4002). Styles are compiled once for every render, and a value from a request written into CSS could end the rule and add its own. Put dynamic values on the element instead, with `style:width="{percent}%"`, or set a custom property there and read it in the stylesheet:

::Sample(name="errors/WHIP4002.fixed")

## Limits

::Callout(title="Not built yet")
  Styles of a component reached only through a TypeScript file (a component passed as a prop, or re-exported from a `.ts` module) are not found, because the style list follows template imports. Import such components in the template that renders them, or put their styles in a stylesheet the layout imports. `whippet check` reports interpolation but not CSS syntax errors, which need the loader.

- Plain `@import` inside a stylesheet is not supported: import each file from the template, or use Sass's `@use`.
- Stylesheets imported from TypeScript files are left to Bun and never reach a page.
- A page without `@whippetHead` gets no styles.
