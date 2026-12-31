# 0807: `whippet bench --rate` and per-path results: tests and gaps

**Status:** accepted, 2026-12-31. Closes [0805](0805-bench-rate.md) and [0806](0806-bench-per-path.md).

## Tests

`packages/whippet/test/cli/bench.test.ts` adds tests against the same local `Bun.serve`, which now has a `/gate`
route: once armed, its next request stalls the whole server for 200 ms, and every request arriving meanwhile waits
for the end, as a pause would.

- With one connection, the closed loop sees the stall as one slow request (max over 190 ms, p90 under 50 ms). At
  200/s with one in flight, the open loop counts over 30 requests late and a p90 over 100 ms, while service time
  keeps a p90 under 50 ms. With 100 in flight no request is late and both latencies have a p90 over 100 ms, because
  the requests reach the server on time and meet the stall there.
- 200/s for 1 s sends exactly 200 requests, none late or not sent, at an achieved rate within 10% of the target,
  and ends between 990 and 1,200 ms.
- At 100/s for 500 ms against a page taking 300 ms with one in flight: 2 responses, 1 late, 48 not sent, counted
  as failures of kind `not sent`.
- The warm-up runs on the schedule and is not counted; the rate parses `500`, `500/s`, `2.5/s`, `30/m` and refuses
  0, negatives, `/h`, words and more than 100,000.
- A threshold on p90 fails on the corrected latency; the table has `Service` and `Rate` rows and the summary names
  the target; the late and not-sent notes are exact.
- JSON: the key order in both modes, `rate`, `serviceTime`, `paths` and `coordinatedOmissionCorrected`, and per-path
  rows whose not-sent requests are given to their URL.
- Per path: requests, errors and latency split by URL, no breakdown for one URL, a repeated URL or more than 100,
  short paths on the same origin and a full URL on another, and `-` for a URL that never answered.

The suite passed three runs in a row on Windows and takes about 10 s. Line coverage of `src/cli/bench/` is 100%.

Run against `examples/site` (`whippet build`, `whippet start`) on the machine of the performance guide, closed loop
with 20 connections: 5,828 requests per second, p99 5.98 ms. `--rate 3000/s --concurrency 50`: 3,000 sent per
second, none late, corrected p99 1.33 ms and service p99 1.33 ms. `--rate 8000/s --concurrency 20`, above what the
server serves: 6,165 sent per second, 61,599 late, 18,336 not sent, corrected p99 2.27 s against a service p99 of
5.51 ms, and `--max-p99 50ms` failed the run with exit 1.

## Gaps

- One process still: the scheduler shares its thread with the responses, so at rates near what one Bun process can
  send, the achieved rate falls below the target. It says so; run several processes at a part of the rate each.
- The yield loop before each due time keeps the client busy for up to a millisecond per request at low rates.
- Thresholds are global; there is no per-path limit (0806).
- Not-sent requests have no latency, so a run cut short by `--duration` reports the latency of the requests that got
  through plus a count of the others, not a percentile for all of them.
- Still no WebSocket or Server-Sent Events load, and HTTP/1.1 only (0772).
