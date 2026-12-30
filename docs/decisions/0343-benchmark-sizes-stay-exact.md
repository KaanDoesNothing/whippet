# 0343: Sizes stay exact

**Status:** accepted, 2026-12-30.

`browser runtime (gzip)` and `navigation script (gzip)` are byte counts, the same on every machine. They are not
divided by the calibration, not sampled and not measured twice: they fail `bench:check` at more than 10% growth
over the baseline, as before (0193, 0311). In the baseline they keep the shape `{ "unit": "bytes", "value": n }`.
