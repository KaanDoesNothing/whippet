# Benchmarks

`bench/run.ts` measures:

- **Compile time** of every template in `examples/admin/views` and `bench/fixtures`, in milliseconds per compile.
- **Render throughput** of templates that render statically in milestone 1 (`Login.whip` and a 100-row table),
  in renders per second.
- **Parser throughput** on one generated template of about 2,000 lines, in milliseconds per parse.
- **Escaping**: 1,000 calls of `escape` on text with nothing to escape and on text full of it.
- **HTTP**: `GET /blog` from `bench/fixtures/site` (a 20 KB page inside two layouts) through the Elysia plugin
  in production mode, without compression and with `Accept-Encoding: gzip, deflate, br, zstd`, in requests per
  second (decision 0255).
- **Streaming**: time to the first compressed bytes of `GET /stream`, a page whose only load (50 ms) is deferred, in
  milliseconds (decision 0746). The shell is sent without waiting for the load.
- **Telemetry overhead**: the same page from an app with `telemetry`, with telemetry stopped, traced and exported
  over OTLP/HTTP JSON to a local sink, and traced but not sampled (decision 0729). Telemetry is on only while its own
  entries run.

## Method

Decisions 0340 to 0344 give the reasons; in short:

1. **Calibration.** The run starts by timing a fixed calibration workload (`calibrationWork` in `bench/measure.ts`:
   tokenizing, small objects, a `Map`, string building, a regular expression, sorting and JSON, no Whippet code).
   Its median time per run is printed and stored in the baseline as `calibration`, to show how fast the machine is
   compared with the one that recorded the baseline.
2. **Samples.** Before each benchmark, `Bun.gc(true)` and a warm-up of at least 150 ms and 10 calls. Calls are then
   batched so that one sample takes at least 10 ms, and 41 samples are taken. A calibration sample (at least 4 ms)
   runs before the first sample and after every one.
3. **Relative times.** Each sample is divided by the mean of the two calibration samples around it. Load from other
   processes slows both, so it mostly cancels. The baseline stores, per benchmark, the median and the median absolute
   deviation (MAD) of these relative times, and the plain median (`value`, in ms or ops/s) for reading.
4. **Verdict.** A timed result fails when its relative median is more than 25% above the baseline's **and** the
   lower end of its 99% confidence interval is above the upper end of the baseline's (half-width
   `2.576 × 1.2533 × 1.4826 × MAD / √41`, printed as `±x%`). A flagged result is measured once more and fails only
   if the second measurement is flagged too.
5. **Sizes** (gzipped browser runtime and navigation script) are exact and fail at more than 10% growth, with no
   calibration or second measurement.

`bun run bench:check` takes about 20 seconds.

The current baseline (decision 0344) was recorded on an AMD Ryzen 7 5800, Windows 11, Bun 1.5.0, with other
programs using about 37% of the CPU: calibration 0.575 ms per run, per-sample MAD of the relative times 7 to 17%,
so the 99% interval of a median is about ±5 to ±13%.

```bash
bun run bench               # measure and compare with bench/baseline.json
bun run bench -- --update   # measure and write bench/baseline.json
bun run bench:check         # fail when a result is clearly more than 25% slower, twice (part of `bun run check`)
```

## Recording the baseline

Results are compared relative to the calibration workload, so one baseline serves a quiet desktop, a busy one and
a CI runner of a similar CPU family. The ratio between Whippet's code and the calibration workload still differs a
little between CPU types and operating systems: if the check fails on CI for every entry by a similar amount while
it passes locally, re-record the baseline on the CI runner type rather than raising the tolerance.

1. Run `bun run bench -- --update` with as little else running as possible.
2. Commit `bench/baseline.json`. It records the time, the machine, the method, the calibration time and every
   result. A baseline from the earlier method (no `method` field) cannot be compared; `bench:check` asks for a new one.
3. Re-record it whenever the fixtures change or a slowdown is accepted on purpose, and say why in the commit.

`WHIPPET_BENCH_TOLERANCE` overrides the allowed slowdown (default `0.25`). The calibration, the interval test and the
second measurement handle noisy machines; do not raise it to hide a regression.

`bun bench/phases.ts` prints compile time per phase (parse, analyze, generate) for each admin template; it is a
profiling aid, not part of the check (decision 0250).

Until `compile()` works, the harness prints "compiler not ready" and measures nothing; `bench:check` then fails.
Browser runtime size is added once a browser runtime exists (milestone 3).
