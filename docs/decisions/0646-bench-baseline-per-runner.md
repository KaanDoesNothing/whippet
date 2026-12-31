# 0646: One benchmark baseline per kind of machine

**Status:** accepted, 2026-12-31.

The calibrated benchmark (0340–0344) divides each timing by a fixed workload's time, which cancels out a machine
being faster or slower overall. It cannot cancel out differences in how two CPUs run different kinds of code. On
GitHub's runners, rendering the admin Login page measured 29% slower relative to the calibration than on the Ryzen
machine the baseline was recorded on, while every other entry passed. As 0342 says, the fix is a baseline recorded on
the CI runner type, not a looser tolerance.

- `bench/run.ts` reads `WHIPPET_BENCH_BASELINE`, defaulting to `bench/baseline.json` for local runs.
- CI sets it to `bench/baseline.ci.json`.
- `.github/workflows/bench-baseline.yml` is run by hand on GitHub: it records the baseline on `ubuntu-latest` and
  uploads it as an artifact, which is reviewed and committed like any other change. The tolerance stays 25% for
  timings and 10% for sizes.

## Update (same day): one timing baseline per CPU model

The next CI run landed on an AMD EPYC 7763 instead of the Intel Xeon 6975P-C the CI baseline was recorded on, and
small compiles measured 30–60% slower relative to calibration. GitHub's `ubuntu-latest` pool mixes CPU models, so:

- `WHIPPET_BENCH_BASELINE` may name a folder; the check then reads `<folder>/<cpu-model-slug>.json`. CI uses
  `bench/baselines/ci/`, and the manual workflow uploads the file for the CPU it ran on.
- With no file for the current CPU, timings are reported but not compared, and the check says how to record one.
- **Sizes always compare with `bench/baseline.json`**, whatever timing file is used, so recording a timing baseline
  can never raise a size budget. (Recording the first CI file had quietly taken in a navigation script 21.5% over
  its budget; that growth is now being removed instead, decision 0647.)
