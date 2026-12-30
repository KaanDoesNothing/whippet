# 0044: Benchmark harness and regression check

**Status:** accepted, 2026-12-30; measurement and comparison replaced by [0340](0340-benchmark-sampling.md) to
[0344](0344-benchmark-baseline-re-recorded.md) (calibrated samples, interval test, second measurement).

## Decision

`bench/run.ts` measures compile time for every admin template and `bench/fixtures`, and render throughput for
`Login.whip` and a 100-row table. Each value is the median of five rounds of about 200 ms after a warm-up.
`--update` writes `bench/baseline.json` with the time, the machine and every result. `--check` fails when any
result is more than 25% slower than the baseline, or when a baseline entry was not measured.
It adds no dependency.

## Why

The brief asks for a recorded baseline in milestone 1 and a CI failure on a large regression. A median over
rounds is stable enough for a 25% threshold on one machine.

## Consequences

- Timings depend on the machine. The baseline must be recorded on the kind of machine that runs the check
  (see `bench/README.md`). `WHIPPET_BENCH_TOLERANCE` exists for noisy machines and must not hide a regression.
- Browser runtime size joins the benchmark once a browser runtime exists (milestone 3).
