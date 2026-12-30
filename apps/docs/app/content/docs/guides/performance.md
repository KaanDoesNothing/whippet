---
title: Performance
description: What the benchmarks measure and their numbers, response compression, ETags and Cache-Control.
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

What Whippet measures, the numbers it got, and the compression and caching it does for you. Whippet is an experiment, and these numbers come from one desktop machine, not from production traffic.

## What is measured

`bun run bench` runs `bench/run.ts`. Every number is the median of five rounds of about 200 ms after a warm-up, and `bun run check` fails when one is more than 25% worse than `bench/baseline.json`.

- Compile time of every template in the admin example and in `bench/fixtures`.
- Parser throughput on one generated template of about 2,000 lines.
- Render throughput of a login page and of a 100-row table whose rows need escaping in text, attributes and URLs.
- 1,000 calls of `escape` on text with nothing to escape, and on text full of it.
- A request for a 20 KB page inside two layouts, through Elysia, without compression and with a browser's `Accept-Encoding`.
- The size of the browser runtime, gzipped.

`bun bench/phases.ts` splits compile time into parsing, analysis and code generation for each admin template.

## Numbers

Measured on an AMD Ryzen 7 5800 (8 cores) with Windows 11 and Bun 1.5.0, on 30 December 2026. The machine was otherwise nearly idle; runs a minute apart still differ by up to a quarter, so read these as orders of magnitude.

| Benchmark | Result |
| --- | --- |
| Compile `Login.whip` (a form page) | 0.15 ms |
| Compile `Users.whip` (the largest admin page, with live components) | 3.9 ms |
| Parse a 2,000-line template | 19 ms |
| Render the 100-row table | about 11,600 renders per second |
| `escape` on plain and on special text, per call | 15 ns and 226 ns |
| `GET` of a 20 KB page with two layouts, uncompressed | about 5,500 requests per second |
| The same request with Brotli | about 4,300 requests per second, 931 bytes sent instead of 20,727 |

Compile time matters in development only: `whippet build` compiles every template once, and the built server compiles nothing.

## Compression

Text responses of 1 KB or more are compressed when the browser accepts it: HTML, CSS, JavaScript, JSON, XML, SVG, plain text, CSV and Markdown. Whippet picks Brotli, then zstd, then gzip from the request's `Accept-Encoding`, and adds `Vary: Accept-Encoding` so caches keep the versions apart. Pages, `render`, error pages, your own routes that return a `Response`, files from `public/` and the browser runtime are all covered.

Responses that are small, binary, already encoded, partial (`Range`), event streams, or marked `Cache-Control: no-transform` are sent as they are. To have JSON from your own routes compressed, return `Response.json(data)` rather than a plain object.

`whippet build` writes `.br`, `.zst` and `.gz` files next to every text file of 1 KB or more in `dist/public` (your static files and prerendered pages) and next to the extracted stylesheets, at the highest levels. `whippet start` sends those files without compressing anything per request, and static hosts that understand precompressed files can do the same.

::Callout(title="Secrets in compressed pages" tone="warning")
  Compressing a page that holds a secret next to text an attacker can choose lets the attacker guess the secret from the response size (the BREACH attack). Whippet itself puts no secret in pages. If your pages contain tokens or keys and also echo request input, turn compression off or mask those values.

## Caching

Files from `public/` and prerendered pages carry an `ETag` (a hash of the content) and `Last-Modified`. A browser that asks again with `If-None-Match` or `If-Modified-Since` gets `304 Not Modified` and no body when the file has not changed.

::Snippet(file="framework/http-headers.txt")

- Files from `public/` default to `Cache-Control: no-cache`: the browser keeps them but checks each time. Their names do not change when their content does, so a longer lifetime could serve old files after a deploy.
- Prerendered pages use `no-cache` too.
- Extracted stylesheets and the browser runtime have a hash of their content in their name, so they are cached for a year as `immutable`.

## Options

Both are set with `http` in `whippet.config.ts` or in the plugin's options.

::Snippet(file="framework/http-options.ts")

- `compress`: `false` turns compression off for pages, routes, the runtime and `public/`. Defaults to `true`.
- `publicCacheControl`: the `Cache-Control` of files from `public/`. Defaults to `"no-cache"`. Use a long lifetime only for files whose names change with their content.
