# 0772: `whippet bench`: tests and gaps

**Status:** accepted, 2026-12-31. Closes [0770](0770-bench-command.md) and [0771](0771-bench-measurement.md).

## Tests

`packages/whippet/test/cli/bench.test.ts` runs against a local `Bun.serve` and takes a few seconds: every flag and
each usage error with its exact message, times and local hosts, the histogram's accuracy and ends, the
concurrency limit (a server counting requests in flight sees exactly `--concurrency`), exact request counts with the
warm-up excluded, path rotation and status counting, redirects left alone and followed, method, headers and body
sent, timeouts, refused connections, failure kinds, the table, the JSON keys, each threshold failing with exit 1,
an unreachable server, a remote target refused without `--yes`, asked about on a terminal, and loaded with `--yes`,
the keep-alive warning, and progress lines. Line coverage of `src/cli/bench/` is 100%.

Run against `examples/site` (`whippet build`, `whippet start`) on the machine of the performance guide: about 5,200
requests per second for `/` with 20 connections, p99 7.5 ms.

## Gaps

- No open-loop mode (`--rate <n>/s`) and so no correction for coordinated omission; see 0771. Closed by
  [0805](0805-bench-rate.md).
- One process: above 64 connections Bun's fetch reopens some connections, and one client process may saturate
  before a multi-worker server does. Run several `whippet bench` processes and add the numbers.
- HTTP/1.1 only in practice; Bun's HTTP/2 client is experimental and not offered.
- No per-path breakdown when several paths rotate: the numbers are for all of them together. Closed by
  [0806](0806-bench-per-path.md).
- No WebSocket or Server-Sent Events load.
