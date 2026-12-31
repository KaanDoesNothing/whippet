---
title: Fonts
description: "Self-hosted web fonts from Google Fonts or your own files: downloaded at build time, preloaded, font-display swap and size-adjusted fallbacks."
imports:
  Snippet: ../../../components/Snippet.whip
---

The `fonts` option serves your web fonts from your own site. Fonts from Google Fonts are downloaded when the site builds, so a visitor's browser never contacts a third party: no request tells Google who read which page, and there is nothing to ask consent for. Every face gets `font-display: swap`, the main file is preloaded, and a local fallback font is resized to take the same room, so text does not jump when the web font arrives.

::Snippet(file="framework/config-fonts.ts")

Use a family through its custom property, `--font-<name>`, which lists the font, its fallback and the generic family. The example site's layout sets it on `body`:

::Snippet(file="examples/site/app/pages/_layout.whip")

With Tailwind, point a theme font at it: `@theme { --font-sans: var(--font-inter); }`.

## How it works

`@whippetHead` writes a preload link for each family's main file (Latin, upright, the weight nearest 400) and a link to one stylesheet, `/_whippet/fonts/<hash>.css`:

::Snippet(file="framework/fonts-output.txt")

- **Google Fonts.** Whippet asks the Google Fonts CSS API for the family's faces in the chosen subsets, downloads every WOFF2 file, and keeps both in `.whippet/fonts`, named by a hash of their address. Later runs, offline ones too, read the cache. `whippet build` copies the files into the build's asset folder and writes a manifest; the built server reads it and never downloads anything.
- **Local files.** `source: "local"` takes `app/fonts/<name>-<weight>.woff2` (and `-italic` before the extension for italic), with the name in lower case and `-` for spaces. A path such as `"./app/fonts/inter.woff2"` is one file for every weight, as a variable font is.
- **Names and caching.** Files are served under `/_whippet/assets/` with a hash of their content in the name, like imported images (see [Images and assets](/guides/images-and-assets)), and the stylesheet's name is a hash of its text. Both are cached for good in production.
- **Fallback metrics.** Whippet reads the font's `head`, `hhea`, `OS/2`, `cmap` and `hmtx` tables (from WOFF2, WOFF, TrueType or OpenType), works out the average width of English text, and writes `<name> Fallback`: Arial, Times New Roman or Courier New with `size-adjust`, `ascent-override`, `descent-override` and `line-gap-override`.

## Options

Each entry of `fonts.families`:

| Option     | Type                                     | Default                  | Example                     |
| ---------- | ---------------------------------------- | ------------------------ | --------------------------- |
| `name`     | `string`                                 | required                 | `"Inter"`                   |
| `source`   | `"google"`, `"local"` or a path          | required                 | `"./app/fonts/inter.woff2"` |
| `weights`  | `number[]`                               | `[400]`                  | `[400, 700]`                |
| `styles`   | `"normal"` and `"italic"`                | `["normal"]`             | `["normal", "italic"]`      |
| `subsets`  | `string[]`                               | `["latin", "latin-ext"]` | `["latin", "cyrillic"]`     |
| `fallback` | `"sans-serif"`, `"serif"`, `"monospace"` | `"sans-serif"`           | `"serif"`                   |
| `preload`  | `boolean`                                | `true`                   | `false`                     |

## Security

Only files on `https://fonts.gstatic.com/` are downloaded from a Google Fonts answer, and every weight and range is checked before it reaches the stylesheet. Font files are served with the other assets, with `X-Content-Type-Options: nosniff`, so a Content-Security-Policy with `font-src 'self'` allows them.

## Limits

- A failed download in development leaves pages in their fallback fonts and prints the reason; a failed download fails `whippet build`.
- Local files must be WOFF2 or WOFF. Convert TrueType files first.
- The fallbacks use the operating system's Arial, Times New Roman or Courier New. On a system without them the browser picks another fallback, which may still shift a little.
