# 0820: Live test fixtures must not share registry ids

**Status:** accepted, 2026-12-31. Fixes a CI flake (run 53028631971, attempt 1; the rerun passed on the same
commit).

## What happened

`bun test` runs every test file in one process, so the live registry (`src/live/registry.ts`) is shared by all of
them, and a later registration under an id replaces the earlier one (on purpose: `bun --hot` re-evaluates a
changed module).

Two test helpers registered a live component under the id `test/live/Todos`:

- `test/live/fixtures.ts` defines `Todos` by hand with that id;
- `test/live-compiler/load.ts` compiled every fixture with the id `test/live/${name}`, so the compiled
  `test/live-compiler/fixtures/Todos.whip` (a different component: `form.done`, no `items`) took the same id.

Bun's file order is not fixed. When `test/security/audit-probes.test.ts` (which imports `test/live/fixtures.ts`)
ran first, then `test/live-compiler/served.test.ts`, then `test/live/*`, the fixtures module was already cached and
not re-evaluated, so the registry kept the compiled component. The first render still used the hand-written
definition, but each action looked the snapshot's id up in the registry, found the other component, and its
schema refused the state: a 500 with `{"error":"Todos state \"form\" ... does not match its schema."}`. That
broke 24 tests in `endpoint.test.ts` and the registry test in `render.test.ts`. In attempt 2 Bun ran `test/live`
first, so nothing replaced it.

The "JSON Parse error: Unexpected EOF" in the log came from the tests reading `result.snapshot ?? ""` out of that
error body, not from an empty response: the endpoint's 500 carried its JSON error as it should, so there is no
product bug.

Reproduced on Windows with
`bun test ./test/security/audit-probes.test.ts ./test/live-compiler/served.test.ts ./test/live/render.test.ts ./test/live/endpoint.test.ts`
(25 failures, the same as CI).

## Decision

`test/live-compiler/load.ts` compiles with the id `test/live-compiler/${name}`. A test in
`test/live/render.test.ts` loads the compiled Todos fixture and checks that `test/live/Todos` still names the
hand-written definition; it fails without the change, whatever the file order.

The registry keeps replacing on re-registration: hot reload needs it, and a warning on a duplicate id would fire
on every reload.
