# 0806: `whippet bench`: results per path

**Status:** accepted, 2026-12-31. Part of item 3 of [0022](0022-loop-wave-four.md), closing a gap of
[0772](0772-bench-tests-and-gaps.md).

## Decision

When two or more distinct URLs rotate (`--path`, `--paths-file`), the run keeps for each its requests, its errors
(no response, not sent, or a 4xx or 5xx status) and a latency histogram, and the report shows them in a table under
the main one, in the order given:

```text
Path      Requests  Errors  p50     p99
/         6,667     0       289 µs  2.31 ms
/about    6,667     0       415 µs  2.94 ms
/contact  6,666     0       444 µs  3.65 ms
```

- A URL on the origin of the first one is written as its path and query; another origin is written in full. A URL
  that never answered shows `-` for its latencies.
- In rate mode the latencies are the corrected ones (0805), and requests not sent are given to the URL they were due
  for, so each row's requests add up to the total.
- JSON has `paths`: `[{ url, requests, errors, p50, p99 }]`, or `null` with one distinct URL (the main table already
  says it all) and above 100 distinct URLs. Each histogram is about 92 KB (0771), so 100 of them stay under 10 MB;
  a `--paths-file` of thousands of URLs keeps only the totals.
- A URL repeated in the rotation is one row: rows are keyed by the full URL.
- **Thresholds stay global.** A per-path form (`--max-p99 /api=50ms`) was considered and left out: it needs a syntax
  for matching paths, and running `whippet bench` once per page with its own limits already does it.

## Rejected

- p90, avg and max per path: the row would be as wide as the main table for every path; p50 and p99 show the typical
  and the tail, and `--json` with one path at a time gives the rest.
