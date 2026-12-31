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
