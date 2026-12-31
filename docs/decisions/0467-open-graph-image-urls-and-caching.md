# 0467: Open Graph image URLs, caching and builds

**Status:** accepted, 2026-12-30. Part of [0466](0466-open-graph-images-and-resvg.md). Extends [0214](0214-head-and-seo.md).

## Which pages

A page asks with a `@route` load named `og` (an object of strings, numbers, booleans or `null`, or `true`), or `og`
in a Markdown page's frontmatter, the way 0214 reads `title`, `description` and `image`. A page's own `image` wins.
`no-unused-state` treats `og` as read in pages. `router/page.ts` passes the `PageInfo` through `withOgImage`, which
sets `image` to `<path>/og/<hash>.png`; the existing tags then write `og:image` and `twitter:card`.

## The hash is of what is drawn

The hash is the SHA-256 (16 hex digits) of the rendered SVG and of the font files' bytes. Not of a path, a time or
a random id: the first version hashed the template's absolute path, so two builds of the same source in different
folders got different URLs. Now the same source gives the same URL and the same PNG bytes on every build and
machine (resvg is deterministic), and a change to the template, its props or a font gives a new URL, so the PNG can
be served `immutable`. `test/extras/deterministic.test.ts` builds twice, in two processes from two copies of the
fixture, and compares every generated file's name and bytes. The SVG is rendered on each page render to get the
hash; it is a small component render.

## Caching and serving

The props are kept in storage (`storage("og")`, `props:<hash>`, 0405) when a page hands the URL out; a request for a
hash nobody handed out is a 404, so crawlers cannot make the server draw text of their choosing. The first request
renders and stores `png:<hash>` (base64); concurrent requests share one render. With a persistent driver, other
processes and restarts reuse both. Props are limited to 4 KB.

## Builds

Prerendering runs the built server in the same process as the pages, so after the pages it asks `extrasFiles()` for
every image URL this process handed out and writes each into `public/` at its URL path (an existing file is kept).
For `--static` builds the color mode script and the font stylesheet are written the same way (0464, 0461).

## Limits

`whippet build --compile` does not embed the WebAssembly file; prerendered images are files and work.
