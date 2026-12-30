# Benchmarks

`bench/run.ts` measures:

- **Compile time** of every template in `examples/admin/views` and `bench/fixtures`, in milliseconds per compile.
- **Render throughput** of templates that render statically in milestone 1 (`Login.whip` and a 100-row table),
  in renders per second.

Each number is the median of five rounds of about 200 ms, after a warm-up.

```bash
bun run bench               # measure and compare with bench/baseline.json
bun run bench -- --update   # measure and write bench/baseline.json
bun run bench:check         # fail when a result is more than 25% worse than the baseline (part of `bun run check`)
```

## Recording the baseline

Timing depends on the machine, so the baseline must come from the same kind of machine that runs the check.

1. Run `bun run bench -- --update` on the machine (or CI runner type) that runs `bun run check`, with nothing
   else busy.
2. Commit `bench/baseline.json`. It records the time, the machine and every result.
3. Re-record it whenever the fixtures change or a slowdown is accepted on purpose, and say why in the commit.

`WHIPPET_BENCH_TOLERANCE` overrides the allowed slowdown (default `0.25`) for noisy machines. Do not raise it
to hide a regression.

Until `compile()` works, the harness prints "compiler not ready" and measures nothing; `bench:check` then fails.
Browser runtime size is added once a browser runtime exists (milestone 3).
