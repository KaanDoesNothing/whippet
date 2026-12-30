# 0341: When a slower result is a regression

**Status:** accepted, 2026-12-30. Replaces the comparison part of [0044](0044-benchmark-harness.md).

## Decision

A timed entry fails `bench:check` only when **all** of these hold:

1. Its median relative time ([0342](0342-benchmark-machine-calibration.md)) is more than 25% above the
   baseline's (`WHIPPET_BENCH_TOLERANCE`, unchanged).
2. The slowdown is clear given the spread: the lower end of the current result's 99% confidence interval for the
   median is above the upper end of the baseline's. The half-width is `2.576 × 1.2533 × 1.4826 × MAD / √n`
   (standard error of a median from a MAD-based σ). With 41 samples and a MAD of 10%, that is about ±7.5%.
3. Measured **once more** right away (fresh GC, warm-up and samples), it fails 1 and 2 again.

## Why this does not loosen the check

- The threshold is still 25%. The interval test only matters when the median is past 25% and the samples are so
  spread that the two intervals overlap; a real 25% slowdown on a machine as noisy as the one the baseline was
  recorded on (MAD 7 to 17%) has non-overlapping intervals.
- A real regression is slower every time it is measured, so measuring twice costs nothing for real regressions and
  removes one-off bursts of load.
- A Mann–Whitney test on the raw samples was considered. It needs every baseline sample stored (about 800 numbers)
  and answers "different", not "more than 25% slower"; the interval test needs only median, MAD and count.

Evidence that it still catches a 2x slowdown is in [0344](0344-benchmark-baseline-re-recorded.md).
