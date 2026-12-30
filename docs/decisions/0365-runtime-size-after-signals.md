# 0365: Runtime size after the signals runtime, and a lower baseline

**Status:** accepted, 2026-12-30. Milestone 9. Follows [0273](0273-runtime-size-and-signals-note.md) and
[0343](0343-benchmark-sizes-stay-exact.md).

`bench/run.ts`, `browser runtime (gzip)`, the minified runtime gzipped as servers send it:

| When                                              | Minified | Gzipped    |
| ------------------------------------------------- | -------- | ---------- |
| Baseline before this milestone (0344)             |          | 29,192     |
| Measured at the start of milestone 9 (2b8c4d6)    | 86,412   | 29,685     |
| With `signals.ts` and `morph.ts`, no dependencies | 28,369   | **10,412** |

About 65% less: almost all of it was Alpine's directives, evaluator and scheduler, which the runtime never used.
The navigation script (`navigation script (gzip)`) did not change.

Only the `browser runtime (gzip)` entry of `bench/baseline.json` is set to the new size, by hand: sizes are exact
(0343) and need no machine calibration, and re-recording the whole file would also move the timing baselines for
no reason. The `--check` budget stays relative (10% growth), so from now on it guards 10,412 bytes, not 29,192.
