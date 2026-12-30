# 0371: Hashed asset names, serving and the build output

**Status:** accepted, 2026-12-30. Item 4 of [after milestone 9](../plans/after-milestone-9.md).

## Names

An imported file is served as `<stem>.<hash>.<ext>`: the file name reduced to letters, digits, `-` and `_` (at
most 48), the first 16 hex digits of the SHA-256 of its bytes, and its lowercase extension. A resized copy adds its
width: `hero.3f9a0c1d2e4b5a6c.640w.jpg`. The stem keeps URLs readable in the network panel; the hash makes the URL
change with the content, so it can be cached for good.

## Serving

The Elysia plugin answers `GET` and `HEAD` under `<path>/assets/` (`/_whippet/assets/` by default) from an
`onRequest` hook, like the extracted stylesheets ([0152](0152-styles-in-the-page-head.md)):

- **Production with a build:** the file from `<root>/_whippet/assets/<name>`, which `whippet build` wrote, with
  `Cache-Control: public, max-age=31536000, immutable`, `ETag`, `Last-Modified` and precompressed variants through
  `fileResponse` ([0253](0253-http-caching.md)).
- **Development, or production without a build:** the source file the loader recorded under that name, with
  `no-cache` in development (the browser revalidates with the `ETag`) and the immutable header in production.

Every asset response carries `X-Content-Type-Options: nosniff`.

## `whippet build`

The build passes its own record to `whippetPlugin({ assets })`. Before prerendering (which serves them), it writes
every recorded file and its resized copies to `_whippet/assets/` under the plugin root, and precompresses that
folder with the others ([0254](0254-precompressed-build-output.md)): SVG gets `.br`, `.zst` and `.gz`; raster images
and fonts are compressed already and get none.

`whippet build --static` copies the folder to `public/<path>/assets/`, where the prerendered pages link the files.
Its check for missing browser files ([0302](0302-static-build.md)) leaves `<path>/assets/` out: the build writes
every file the loader recorded, so a missing one could only be a URL quoted as text, as in the docs' own code
samples, which the check would wrongly report.
`whippet build --compile` embeds it with the rest of `dist/` ([0301](0301-embedded-files-at-runtime.md)).

## Not chosen

- **Serving from `public/`:** names there carry no hash and get `no-cache`, and a generated folder inside `public/`
  would mix the author's files with the build's.
- **Hashing at request time:** a second instance behind a load balancer could be asked for a name it never computed,
  as 0152 found for stylesheets.
