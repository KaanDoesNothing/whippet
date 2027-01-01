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

#### Open and closed loops

By default the load is a closed loop: each connection waits for its response before sending the next request, so the server sets the pace. That finds the most requests per second the app serves, but it hides stalls. When the server pauses for 200 ms, the requests the connections would have sent meanwhile are never sent, so the pause shows up as a few slow requests instead of the many that real users, who do not wait for each other, would have met. This is coordinated omission, and under overload it makes the percentiles look better than what users see.

`--rate` makes it an open loop, as wrk2 does: requests go out on a fixed schedule, `--rate 500/s` meaning one every 2 ms in total, whatever the responses do, and each latency runs from when the request was due. A request that had to wait, because the server stalled or all `--concurrency` connections were busy, counts that wait.

```sh
whippet bench http://localhost:3000/ --rate 3000/s --duration 10s --concurrency 50 --max-p99 50ms
```

```text
whippet bench: GET http://localhost:4391/, 10.00 s at 3,000 requests per second, at most 50 in flight after 1.00 s of warm-up.
            min      avg      p50      p90      p99      max
Latency     225 µs   322 µs   263 µs   402 µs   1.33 ms  4.88 ms
Service     224 µs   314 µs   262 µs   387 µs   1.33 ms  4.88 ms
Requests    30,000 in 10.00 s, 3,000/s
Rate        target 3,000/s, sent 3,000/s, 0 late, 0 not sent
Transfer    76.8 MB, 7.68 MB/s
Status      200: 30,000
Failures    none
whippet bench: 3,000 requests per second (target 3,000/s), p99 1.33 ms, 0 errors.
```

- `Latency` runs from when each request was due, and the `--max-*` limits apply to it. `Service` runs from the actual send, as the closed loop measures. Close together, the server kept up; far apart, requests queued.
- `--concurrency` is the most requests in flight. A request due while all are busy waits for one and is counted late; a request still waiting when `--duration` ends is not sent and counts as a failure (`not sent`) and an error, so nothing is skipped silently. Its time is in neither latency row.
- The `Rate` row compares the target with the rate achieved. At 8,000 per second with 20 connections, more than `examples/site` serves on this machine, it read `target 8,000/s, sent 6,165/s, 61,599 late, 18,336 not sent` with a p99 of 2.27 s, while `Service` stayed at a p99 of 5.51 ms.

Use the closed loop to find the most an app serves, and to compare two builds at the same concurrency. Use `--rate` to check latency at the traffic you expect, a little below the closed-loop maximum, and in CI with `--max-p99`: a stall then fails the run instead of hiding.

#### Several pages

With several distinct URLs, from `--path` or `--paths-file`, a table under the main one gives each page its own numbers:

```text
Path      Requests  Errors  p50     p99
/         6,667     0       289 µs  2.31 ms
/about    6,667     0       415 µs  2.94 ms
/contact  6,666     0       444 µs  3.65 ms
```

Paths on the URL's origin are written short. The `--json` report has the same rows in `paths`. Thresholds apply to the whole run.

### Finding what is slow

With 20 connections, a p50 of 100 ms means about 5 ms of work per request, queued 20 deep, not one slow step of 100 ms. To see where those milliseconds go, run the built server under Bun's CPU profiler while `whippet bench` loads it, then open the `.cpuprofile` file in Chrome DevTools (Performance, load profile) or VS Code:

```sh
whippet build
NODE_ENV=production bun --cpu-prof --cpu-prof-dir=profiles dist/server.js
whippet bench http://localhost:3000/projects/WEB --duration 15s --concurrency 20 --header "Cookie: ..."
```

Ctrl+C stops the server gracefully, and the profile is written as it exits. Sort by total time and look for your own loads and components, the queries under `traceQuery`, and functions that run once per row. Time the server spends waiting shows up under whatever ran last, often the jobs worker or a `setTimeout`, so read those large native entries as idle.

For the queries themselves, the **Page** tab of the [DevTools](/guides/devtools) in `whippet dev` shows each request's trace, with every query and its duration. A live component runs its guard and loads again on every refresh, so a component that reads a row the page has also read costs one more query on the first render; that is usually cheaper than the state it would take to pass the row down.

[Decision 0890](/contributing/decisions) has the measurements of the tracker example found this way.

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
- `whippet bench` runs in one process. Above 64 connections Bun reopens some connections, and one client may saturate before a server with several workers does: run several `whippet bench` processes and add the numbers. With `--rate`, the schedule is kept to about a tenth of a millisecond, and a client that cannot send fast enough shows as a rate achieved below the target.
- Per-page numbers stop at 100 distinct URLs, and the latency limits cannot be set per page.
- Responses that are small, binary, already encoded, partial (`Range`), event streams, or marked `Cache-Control: no-transform` are not compressed.
- Files from `public/` keep their names when their content changes, so they are not cached for long by default.
