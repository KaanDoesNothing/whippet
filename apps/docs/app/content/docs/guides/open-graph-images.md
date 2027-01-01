---
title: Open Graph images
description: "Generated 1200 × 630 link preview images from a .whip template: load og in @route, SVG to PNG at build time or on first request, cached."
imports:
  Snippet: ../../../components/Snippet.whip
---

Link previews in chats and social networks show a page's `og:image`. With the `og` option, Whippet draws one for every page that loads `og`: a `.whip` template renders an SVG, which becomes a 1200 × 630 PNG when the site prerenders, or on the first request for it. The image's URL holds a hash of its text, so it is cached for good and changes when the text does.

::Snippet(file="framework/config-og.ts")

The template is a component that renders one `<svg>`:

::Snippet(file="examples/site/app/og/Default.whip")

A page asks for an image with `load og`. Its keys become the template's props, next to `title`, `description` and `path`:

::Snippet(file="examples/site/app/pages/about.whip")

A Markdown page writes `og: true`, or an object, in its frontmatter. A page with its own `load image` keeps that image.

## How it works

- When the page renders, `page.image` becomes `/_whippet/og/<hash>.png`, and `@whippetHead` writes `og:image` (absolute, with `site.url`) and `twitter:card` as for any image (see [Head and SEO](/guides/head-and-seo)). The template's props are kept in storage under `og:` (see [Storage](/guides/storage)).
- The first request for the image renders the template, turns the SVG into a PNG, and keeps the PNG in storage. Later requests, and other processes that share a persistent storage driver, get the stored PNG.
- `whippet build` writes every image its prerendered pages linked into `dist/public/_whippet/og/`, so a static host serves them too.

The SVG is turned into a PNG by resvg compiled to WebAssembly. Install it once: `bun add @resvg/resvg-wasm`. There is nothing native to build.

## Options

| Option     | Type                         | Default  | Example                     |
| ---------- | ---------------------------- | -------- | --------------------------- |
| `template` | `string`, a `.whip` file     | required | `"app/og/Default.whip"`     |
| `fonts`    | `string[]`, `.ttf` or `.otf` | required | `["app/og/inter-bold.ttf"]` |

The renderer has no system fonts, so the image's text uses the files you list; the first is the default family. Name another with `font-family` in the SVG. The others are fallbacks: a character the first font lacks is drawn with the next font that has it, so a small font for one script can be followed by one that covers the accents of another language (`examples/site` lists an ASCII subset of Inter, then a Latin-1 subset of DejaVu Sans for its German page).

When a text has a character that no listed font has, the image would show a box in its place. The server logs a warning naming each character and the page, in `whippet dev` and in the prerender pass of `whippet build`, once per image:

```text
og: /fr/about: no font in og.fonts has "ā" (U+0101), so the image draws a box instead. Add a font that has it to og.fonts; later fonts fill in for characters the first lacks.
```

## Security

Only hashes a page handed out are rendered; any other name under `/_whippet/og/` is not found, so a crawler cannot make the server draw text of its choosing. The props are plain text, numbers and booleans, at most 4 KB, and the template escapes them like any other output.

## Limits

- SVG has no automatic line wrapping: keep texts short, or split them into several `text` elements.
- Text uses only the glyphs of the listed fonts: a character none of them has is drawn as a box, with a warning in the log. The check reads the fonts' character maps (formats 4 and 12), and looks at the text of `text` elements only.
- Rendering one image takes a few tens of milliseconds. With the default memory storage, the PNGs are kept until the server restarts.
- `whippet build --compile` does not embed the WebAssembly renderer yet: prerender the pages that have images.
