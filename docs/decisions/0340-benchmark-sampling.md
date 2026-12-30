# 0340: How a benchmark is sampled

**Status:** accepted, 2026-12-30. Replaces the measurement part of [0044](0044-benchmark-harness.md); records
0340 to 0344 together make `bench:check` robust.

## Problem

`bench:check` was flaky. The same code was flagged "parse generated 2,000-line template is 150% slower" in one run
and was 26% faster in the next. Each result was the median of only five rounds of 200 ms, compared with a fixed
number; sub-millisecond compile entries crossed the 25% threshold from machine noise alone, especially with other
processes running.

## Decision

`bench/measure.ts` measures every timed entry the same way:

1. `Bun.gc(true)`, so garbage left by the previous entry is not collected during this one.
2. Warm-up of at least 150 ms and 10 calls, so the JIT has compiled the hot paths.
3. Calls are batched so one sample takes at least **10 ms**: far above timer resolution, and the clock is read
   twice per sample instead of once per call. (The old loop read `Bun.nanoseconds()` after every call, which was a
   real part of the time of sub-microsecond operations: `escape plain text x1000` and `render Login.whip` measure
   about 25% and 40% faster now for that reason alone.)
4. **41 samples.** Synchronous operations run in a plain loop; only operations that return a promise are awaited,
   so microtask overhead is not counted for code that has none.
5. The result is the **median** and the **median absolute deviation** (MAD), which one GC pause or a burst of load
   elsewhere does not move. `bench/stats.ts` holds these pure functions.

A calibration sample runs between the entry's samples ([0342](0342-benchmark-machine-calibration.md)).

## Consequences

- No new dependency. `bun run bench:check` takes about 20 seconds (was about 25).
- `bench/phases.ts` keeps its simpler five-round median: it is a profiling aid, not a check.
