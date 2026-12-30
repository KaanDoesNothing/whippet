# 0273: Runtime size after client components, and a note for milestone 9

**Status:** accepted, 2026-12-30. Carried out in milestone 9: [0360](0360-signals-runtime.md) to
[0365](0365-runtime-size-after-signals.md).

## Measured

`bench/run.ts`, `browser runtime (gzip)`, on 2026-12-30 with client components, stores, modal dialogs and the
navigation hook of the same milestone in the bundle: **29,192 bytes**, against the 26,784 bytes of the baseline
(+9.0%, inside the 10% that `bench:check` allows). The baseline is not raised here: the next feature that needs room
should first take it from Alpine, below. A page with client components also loads its own bundle (about 1–2 kB
gzipped for the todo example's islands page) and the runtime's 90-byte stylesheet.

## Note for milestone 9: Alpine's reactivity is now cheap to replace

The runtime uses exactly four things from Alpine: `reactive`, `effect` (whose returned runner is called to re-run
at once), `release`, and the morph plugin, all behind `src/client/alpine.ts`. No expression is evaluated by Alpine
(0190, 0260). Yet Alpine is about 20 kB of the 29 kB gzipped, because importing `Alpine` pulls in its directives,
evaluator and scheduler.

A signals module with proxies over plain objects (deep `reactive`, an `effect` that tracks reads and re-runs in a
microtask, `release`) is a few hundred lines and about 1 kB gzipped, and would be swapped in by changing
`alpine.ts` alone. Morph is the larger part to replace (a keyed DOM patcher honouring `data-w-key`, `id` and the
`updating` hook for open dialogs). This is milestone 9's job; nothing is replaced now.
