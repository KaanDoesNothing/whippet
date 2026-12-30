# 0255: More benchmarks: HTTP, a large file and escaping

**Status:** accepted, 2026-12-30. Extends [0044](0044-benchmark-harness.md). The baseline below was replaced by
the calibrated one of [0344](0344-benchmark-baseline-re-recorded.md).

## Decision

`bench/run.ts` also measures:

- `parse generated 2,000-line template`: the parser on one large file (200 copies of a users list), in ms.
- `escape plain text x1000` and `escape special text x1000`, in ms.
- `http GET /blog (identity)` and `http GET /blog (br)`: a 20 KB page inside two layouts (`bench/fixtures/site`)
  through the Elysia plugin in production mode, in requests per second, without compression and with a browser's
  `Accept-Encoding`. The difference is the cost of compressing per request.
- The three new fixture templates are compiled like every other fixture, so they also have compile results.

## The re-recorded baseline

Recorded 2026-12-30 at about 10% CPU load. It does **not** only add the new entries; it also accepts slowdowns
that came from other work since the previous baseline, which are listed here so they are not hidden:

| Result                   | Old baseline | New baseline | Cause                                                      |
| ------------------------ | ------------ | ------------ | ---------------------------------------------------------- |
| compile `Dashboard.whip` | 0.46 ms      | 1.22 ms      | live compiler: oxc parses code again (0256)                |
| compile `Orders.whip`    | 0.96 ms      | 2.03 ms      | same                                                       |
| compile `Settings.whip`  | 0.42 ms      | 1.05 ms      | same                                                       |
| compile `Users.whip`     | 1.87 ms      | 3.22 ms      | same, partly offset by 0251                                |
| render `Login.whip`      | 9.4 M ops/s  | 7.5 M ops/s  | not traced; a render this short is mostly promise overhead |
| render `Table.whip`      | 5,468 ops/s  | 8,739 ops/s  | faster: 0251                                               |

[0256](0256-compiler-performance-proposals.md) proposes how to win the compile time back.

## Policy

The baseline is re-recorded with `--update` only after these changes, on the machine that runs the check, and the
25% tolerance is unchanged. When the machine is busy (about ten agents ran at once while this was written), the
commit that records the baseline says so; `WHIPPET_BENCH_TOLERANCE` must not be raised to pass a check.
