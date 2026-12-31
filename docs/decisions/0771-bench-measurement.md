# 0771: How `whippet bench` measures

**Status:** accepted, 2026-12-31. Part of [0770](0770-bench-command.md).

## Decision

- **Closed loop.** Each of the `--concurrency` connections sends a request, reads the response to the end, and
  only then sends the next. So at most `--concurrency` requests are in flight, which the tests check against a
  server counting them.
- **Coordinated omission is not corrected.** In a closed loop a slow response delays the requests that would have
  been sent meanwhile, so a stall shows up as one slow request rather than many: under overload the percentiles
  look better than what users would see. Correcting it needs a target rate (an open loop, as wrk2 does), which this
  first version does not have. The JSON says so (`"coordinatedOmissionCorrected": false`) and the guide explains
  it.
- **Monotonic clock.** Latency and elapsed time use `performance.now()`. A request's latency runs from just before
  `fetch` until its body has been read fully: a server that sends headers quickly and the body slowly is slow.
- **Warm-up excluded.** `--warmup` (1 s by default) runs the same loop first and counts nothing; the measured phase
  starts once the warm-up requests in flight have finished.
- **The end.** With `--duration`, connections stop sending at the deadline and the requests in flight finish and
  are counted; the elapsed time runs to the last response, so requests per second stays honest. With `--requests`,
  exactly that many are sent.
- **Bounded memory.** Latencies go into a log-linear histogram of microseconds, as HDR histograms do: exact below
  2,048 µs, then 1,024 buckets per power of two, so every percentile is within 0.1% and the histogram is about
  92 KB whatever the run length. Min, max and mean are kept exactly. Values above about 71 minutes count in the
  last bucket.
- **Keep-alive.** The run uses its own `Bun.FetchSession`, so connections are reused between requests and closed
  at the end. Bun's idle pool keeps at most 64 connections per kind: measured on Bun 1.5.0, 64 connections reuse 64
  sockets, 65 open 67, and 128 open over 1,300 in a few seconds. Above 64, `whippet bench` says that some requests
  open a new connection and suggests running several bench processes.
- **Compression off by default.** The run passes `decompress: false`, so bytes are counted as they crossed the
  network and no time is spent inflating them. With that option Bun sends no `Accept-Encoding`, so servers answer
  uncompressed unless `--header "Accept-Encoding: br"` (or gzip, zstd) asks for it; the guide shows both.
- **Timeouts** use an `AbortController` per request, cleared after the body is read, so `--timeout` covers the body
  too. A timeout counts as the failure kind `timeout`.
- **Failure kinds** are a few stable words read from the error: `timeout`, `connection refused`,
  `connection closed`, `too many redirects`, `host not found`, `tls` and `other`.

## Rejected

- A raw HTTP/1.1 client on `Bun.connect`: full control over connections and no pool limit, but a second HTTP
  client to maintain, with chunked encoding, TLS and redirects. `fetch` is what apps and browsers use.
- Sorting every sample: exact percentiles, but memory grows with the run (8 bytes a request, 800 MB for 100 million).
