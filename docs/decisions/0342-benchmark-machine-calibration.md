# 0342: Comparing times relative to a calibration workload

**Status:** accepted, 2026-12-30.

## Decision

`calibrationWork` in `bench/measure.ts` is a fixed workload with no Whippet code: it splits 500 words, builds
small objects, counts in a `Map`, builds an HTML string, escapes it with a regular expression, sorts and writes
JSON. About 0.6 ms per run on the baseline machine.

- The run starts by timing it alone (41 samples); its median is printed, compared with the baseline's, and stored
  as `calibration` in `bench/baseline.json` by `--update`.
- During each entry, a calibration sample of at least 4 ms runs before the first sample and after every sample.
  Each entry sample is divided by the mean of the two calibration samples around it. These **relative times**
  (calibration runs per call) are what the baseline stores and the check compares. The plain median in ms or
  ops/s is kept for reading.
- The baseline has `"method": "calibrated-median-v1"`. A baseline without it (or with another method) is not
  compared, and `bench:check` asks for `--update`. Changing the workload or the method means a new method name and a
  re-recorded baseline.

## Why interleaved rather than one ratio at the start

One ratio measured at the start (the first idea) corrects for a slower machine, but not for load that comes and
goes during the 20 seconds of the run, which is exactly what produced the false "150% slower". Timing the
calibration next to each sample corrects both. On the loaded baseline machine, six back-to-back measurements of
the same entry varied by 24 to 28% in plain time and by 10 to 15% in relative time; in the five `bench:check` runs
of [0344](0344-benchmark-baseline-re-recorded.md) the machine's speed varied from 0.97x to 1.32x the baseline's and no
entry moved more than 24%.

## Limits

- A slowdown of Bun or the CPU itself that hits the calibration workload equally is cancelled out, by design.
- The ratio between Whippet's code and the calibration workload differs somewhat between CPU types and systems
  (CI runs Linux x64 on another CPU). If CI fails every entry by a similar amount while local runs pass, the
  baseline is re-recorded on the CI runner type; the tolerance is not raised.
