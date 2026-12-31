---
title: Performance
description: What the benchmarks measure and their numbers, load testing with whippet bench, response compression, ETags and Cache-Control.
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

What Whippet measures, the numbers it got, and the compression and caching it does for you. Whippet is an experiment, and these numbers come from one desktop machine, not from production traffic.

A prerendered page answers compressed, with an `ETag`, `Last-Modified` and its `Cache-Control`, and a second request for it gets `304 Not Modified`:

::Snippet(file="framework/http-headers.txt")

## How it works

### Compression

Text responses of 1 KB or more are compressed when the browser accepts it: HTML, CSS, JavaScript, JSON, XML, SVG, plain text, CSV and Markdown. Whippet picks Brotli, then zstd, then gzip from the request's `Accept-Encoding`, and adds `Vary: Accept-Encoding` so caches keep the versions apart. Pages, `render`, error pages, your own routes that return a `Response`, files from `public/` and the browser runtime are all covered.

Responses that are small, binary, already encoded, partial (`Range`), event streams, or marked `Cache-Control: no-transform` are sent as they are. To have JSON from your own routes compressed, return `Response.json(data)` rather than a plain object.

`whippet build` writes `.br`, `.zst` and `.gz` files next to every text file of 1 KB or more in `dist/public` (your static files and prerendered pages) and next to the extracted stylesheets, at the highest levels. `whippet start` sends those files without compressing anything per request, and static hosts that understand precompressed files can do the same.

### Caching

Files from `public/` and prerendered pages carry an `ETag` (a hash of the content) and `Last-Modified`. A browser that asks again with `If-None-Match` or `If-Modified-Since` gets `304 Not Modified` and no body when the file has not changed.

- Files from `public/` default to `Cache-Control: no-cache`: the browser keeps them but checks each time. Their names do not change when their content does, so a longer lifetime could serve old files after a deploy.
- Prerendered pages use `no-cache` too.
- Extracted stylesheets, the browser runtime and its lazy chunks have a hash of their content in their name, so they are cached for a year as `immutable`.

### What is measured

`bun run bench` runs `bench/run.ts`. Each benchmark is warmed up, then timed in 41 samples of at least 10 ms, and the number shown is the median. Between samples the benchmark times a fixed calibration workload, so results are compared relative to how fast the machine is at that moment. `bun run check` fails when a result is more than 25% slower than `bench/baseline.json`, clearly beyond the spread of its samples, and again when it is measured a second time.

- Compile time of every template in the admin example and in `bench/fixtures`.
- Parser throughput on one generated template of about 2,000 lines.
- Render throughput of a login page and of a 100-row table whose rows need escaping in text, attributes and URLs.
- 1,000 calls of `escape` on text with nothing to escape, and on text full of it.
- A request for a 20 KB page inside two layouts, through Elysia, without compression and with a browser's `Accept-Encoding`.
- The size of the browser runtime's core and of each of its lazy chunks, gzipped.

`bun bench/phases.ts` splits compile time into parsing, analysis and code generation for each admin template.

### Numbers

Measured on an AMD Ryzen 7 5800 (8 cores) with Windows 11 and Bun 1.5.0, on 30 December 2026. Other programs were using about a third of the CPU, and plain times from runs a few minutes apart differ by up to a third, so read these as orders of magnitude.

| Benchmark | Result |
| --- | --- |
| Compile `Login.whip` (a form page) | 0.11 ms |
| Compile `Users.whip` (the largest admin page, with live components) | 2.6 ms |
| Parse a 2,000-line template | 15 ms |
| Render the 100-row table | about 11,400 renders per second |
| `escape` on plain and on special text, per call | 13 ns and 194 ns |
| `GET` of a 20 KB page with two layouts, uncompressed | about 6,500 requests per second |
| The same request with Brotli | about 4,400 requests per second, 931 bytes sent instead of 20,727 |

Compile time matters in development only: `whippet build` compiles every template once, and the built server compiles nothing.

### Load testing

`whippet bench` sends load to a running app from the outside, as browsers would, and fails when the numbers miss your limits. Build and start the app, then point it at a page:

```sh
whippet build && whippet start &
whippet bench http://localhost:3000/ --duration 10s --concurrency 20 --max-p99 200ms --max-errors 0
```

Against `examples/site` on the machine above:

```text
whippet bench: GET http://localhost:4321/, 10.00 s with 20 connections after 1.00 s of warm-up.
            min      avg      p50      p90      p99      max
Latency     399 µs   3.81 ms  3.60 ms  5.21 ms  7.53 ms  13.3 ms
Requests    52,545 in 10.00 s, 5,252/s
Transfer    134.6 MB, 13.5 MB/s
Status      200: 52,545
Failures    none
whippet bench: 5,252 requests per second, p99 7.53 ms, 0 errors.
```

- Each connection sends its next request once the last response has been read to the end, timed on the monotonic clock. The warm-up (`--warmup`, 1 s by default) is not counted.
- Latencies go into a histogram of fixed size, so a long run uses no more memory, and percentiles are within 0.1%.
- Responses are not compressed unless you ask, as browsers do, with `--header "Accept-Encoding: br"`. Bytes are counted as they were sent.
- `--path` (repeatable) or `--paths-file` rotate through several pages. `--json` prints the report for CI, and each limit that was missed is one line on stderr with exit code 1. Every flag is in the [CLI reference](/reference/cli#whippet-bench).
- It refuses anything but `http://` and `https://`, and a server that is not on this machine needs `--yes`: load only servers you run or are allowed to test.

The latencies are not corrected for coordinated omission: when the server stalls, the requests a connection would have sent meanwhile are never sent, so under overload the percentiles look better than what users see. Compare runs at the same concurrency, and treat a falling requests per second as the sign of overload.

## Options

Both are set with `http` in `whippet.config.ts` or in the plugin's options.

::Snippet(file="framework/http-options.ts")

- `compress`: `false` turns compression off for pages, routes, the runtime and `public/`. Defaults to `true`.
- `publicCacheControl`: the `Cache-Control` of files from `public/`. Defaults to `"no-cache"`. Use a long lifetime only for files whose names change with their content.
- `maxBody`: the largest body a server route reads, in bytes or `"2mb"`, also without `Content-Length`. Defaults to `"1mb"`. See [Server routes](/guides/server-routes#body-size).

## Security

::Callout(title="Secrets in compressed pages" tone="warning")
  Compressing a page that holds a secret next to text an attacker can choose lets the attacker guess the secret from the response size (the BREACH attack). Whippet itself puts no secret in pages. If your pages contain tokens or keys and also echo request input, turn compression off or mask those values.

## Limits

- The numbers come from one desktop machine, not from production traffic.
- `whippet bench` runs in one process. Above 64 connections Bun reopens some connections, and one client may saturate before a server with several workers does: run several `whippet bench` processes and add the numbers. There is no fixed-rate mode yet.
- Responses that are small, binary, already encoded, partial (`Range`), event streams, or marked `Cache-Control: no-transform` are not compressed.
- Files from `public/` keep their names when their content changes, so they are not cached for long by default.
