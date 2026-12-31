---
title: Images and assets
description: Import images and fonts for content-hashed URLs, sizes that stop layout shift, srcset copies and immutable caching.
imports:
  Snippet: ../../../components/Snippet.whip
---

Files in `public/` are served under their own names, so browsers must check them on every visit. An image or font you import instead gets a URL with a hash of its content, which browsers keep for a year without asking, and an image also tells the template how big it is. Nothing to install: Whippet reads and resizes images with Bun's built-in `Bun.Image`.

Import an image like a module, with a path relative to the template. The about page of the example site shows two:

::Snippet(file="examples/site/app/pages/about.whip")

## How it works

### Importing a file

An image import is an object:

- `src`: the URL, such as `/_whippet/assets/harbour.dc66a8e360bdd350.jpg`. The name keeps the file's name, adds a hash of its bytes, and changes when the file does.
- `width` and `height`: the size in pixels, read from the file when it is imported. For a JPEG they follow its EXIF orientation, as the browser does.
- `type`: the MIME type, such as `image/jpeg`.
- `variants`: the smaller copies made for `srcset` (see below).

PNG, JPEG, WebP, AVIF, GIF and SVG are images. `.woff`, `.woff2` and `.ico` import as `{ src, type }`. An SVG needs a `viewBox`, or `width` and `height` in pixels, on its `<svg>` element; without either the import fails and names the file.

The same imports work in TypeScript, for helpers and server routes:

::Snippet(file="framework/asset-values.ts")

### Responsive images with image()

`image()` from `whippet-lang/image` returns the attributes of an `<img>`; spread them on the element. The about page above renders to:

::Snippet(file="framework/image-output.txt")

- **`width` and `height`** reserve the image's space before it loads, so the text below it does not jump. Pass `width` to draw it smaller; `height` follows.
- **`srcset` and `sizes`** let the browser pick the smallest copy that is sharp enough. Without `sizes`, the image is assumed to fill the viewport up to its own width; pass `sizes` when your layout draws it narrower, such as `"(min-width: 48rem) 48rem, 100vw"` for a column of at most 48rem.
- **`loading="lazy"` and `decoding="async"`** by default: images below the fold load when the reader scrolls near them.
- **`priority: true`** is for the one image that is the largest thing on first view, such as a hero: it loads at once with `fetchpriority="high"`. Use it on one image per page at most.
- **`widths`** limits `srcset` to some of the copies, such as `widths: [640, 1280]`.

`alt` is required. `whippet check` reports a call without it, and `image()` throws if it is still missing at runtime. Write what the image shows, or `alt: ""` for a decorative image. An `img` written by hand, like the logo above, is checked by the [img-has-alt](/tooling/eslint/img-has-alt) lint rule.

### Resized copies

Every JPEG, PNG and WebP gets copies at the steps of a fixed ladder below its own width: 320, 640, 960, 1280, 1920 and 2560 pixels, in the same format. A 1600 pixel photo gets four. SVG scales by itself, and GIF and AVIF are served as they are.

`whippet build` writes the copies into the output. During development, and on a server started without a build, each copy is made the first time a browser asks for it and kept in `.whippet/assets/`. Only the widths on the ladder can be asked for, so a request cannot make the server resize to any size.

### Caching

| Where | `Cache-Control` |
| --- | --- |
| `whippet dev` | `no-cache`: the browser checks the `ETag` each time, so an edited image shows on reload. |
| `whippet start` and the drop-in plugin in production | `public, max-age=31536000, immutable`: a changed file gets a new name, so a kept copy is never stale. |
| `public/` | `no-cache` by default, or `http.publicCacheControl`. |

### The build

`whippet build` copies every imported file and its copies to `dist/_whippet/assets/` and precompresses the SVG files of 1 KB or more. Files that nothing imports are not copied.

::Snippet(file="framework/assets-dist.txt")

`whippet build --static` puts them in `dist/public/_whippet/assets/`, where the prerendered pages link them, and `whippet build --compile` embeds them in the executable. The URLs start with the plugin's `path`, `/_whippet` unless your config sets another.

## Options

`image(asset, options)` takes:

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `alt` | string, required | none | `"The harbour at dawn"`, or `""` for a decorative image |
| `width` | pixels | the image's own width | `640` |
| `sizes` | string | the viewport, up to the image's width | `"(min-width: 48rem) 48rem, 100vw"` |
| `priority` | boolean | `false` | `true` |
| `widths` | numbers | every copy | `[640, 1280]` |

`http.publicCacheControl` sets the `Cache-Control` of files in `public/`.

## Security

- Only files that a module imports are served from the asset folder, and only under their hashed name. Another file next to an image, a template or `.env` is never reachable from it.
- SVG files, from imports and from `public/`, are sent with `Content-Security-Policy: sandbox`. An SVG shown in an `<img>` never runs scripts, but one opened on its own would run them with your site's origin; the sandbox stops that. Pages look the same.
- Every asset is sent with `X-Content-Type-Options: nosniff`.
- Import only images you trust. Visitors' uploads belong in storage and should be served from another origin.

## Limits

- `url()` in stylesheets still points at `public/`.
- Images are not converted to other formats, and there is no `<picture>` helper.
- An image imported only from `@client` browser code is not handled; import it in the template and pass its `src`.
