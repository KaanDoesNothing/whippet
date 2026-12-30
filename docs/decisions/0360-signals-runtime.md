# 0360: The runtime's own signals replace Alpine's reactivity

**Status:** accepted, 2026-12-30. Milestone 9 (the brief's milestone 7). Replaces the reactivity half of
[0190](0190-browser-runtime.md), as [0273](0273-runtime-size-and-signals-note.md) proposed.

## What the runtime relied on

Read from `client.ts`, `component.ts` and `stores.ts` before replacing anything: `reactive(object)` (client state,
the `pending` counters, store instances), `effect(callback)` that runs at once, tracks what it reads and runs again
in a microtask after a change, its returned runner that runs it again at once (after every morph), and
`release(runner)`. Compiled client modules only read and assign state through `scope.state` and `scope.stores`:
nested objects, arrays and their methods (`push`, `splice`, `filter` and reassignment). The store persistence effect
reads everything through `JSON.stringify`. No expression is ever evaluated from a string (0260).

## `src/client/signals.ts`

- `signal`, `computed`, `effect`, `release`, `batch`, `untracked`, `reactive`, `toRaw`. Plain functions and objects,
  no classes, no dependencies.
- Push-pull and glitch-free: a change bumps the version of what changed and marks the effects that may depend on
  it; nothing is recomputed then. A marked effect first brings what it read up to date in read order (recomputing
  stale computed values once each) and runs only if a version really changed. A diamond therefore runs its effect
  once with a consistent state, and a computed value that came out equal stops the update.
- Effects run together in a microtask, as Alpine's did, or at the end of the outermost `batch()`. An effect that
  writes what it read is not re-run for it; effects that keep changing each other stop after 100 rounds with an
  error. A failing effect does not stop the others; the first error is thrown after the flush.
- A computed value listens to its sources only while something listens to it, and `release` lets go of every
  source, so released effects and the computed values only they used can be garbage collected (tested with
  `Bun.gc` and `WeakRef`).
- `reactive` is a deep proxy over **plain objects and arrays**: one source per property, created on the first
  tracked read, plus one for the key set (`Object.keys`, `for...in`, `JSON.stringify`). Values are stored raw; the
  same object always gets the same proxy. Array mutators run untracked (a handler that pushes does not come to
  depend on the length), a shrinking length reaches readers of the removed indexes, and `includes`, `indexOf` and
  `lastIndexOf` find an object by itself or by its proxy. Getters on state objects track through the proxy.

## A difference from Alpine, on purpose

Maps, Sets, Dates, class instances and frozen objects are returned as they are: assigning a new one is tracked,
changing one in place (`state.tags.add(x)`) is not. Alpine's reactivity (Vue's) tracked Map and Set methods too.
Client state starts as JSON (the reference says `state name = init` "must be JSON data") and stores are JSON, so
this only matters for a handler that puts a Map into state; `state.tags = new Set([...state.tags, x])` works. It
keeps the module small; a second real use would justify collection support.

## Tests

`packages/whippet/test/client/signals.test.ts` (34 tests): timing and batching, branches and `untracked`,
self-writes, cascading effects and the loop guard, errors, lazy and cached computed values, diamonds (one run, each
node computed once), equality cut-off, cycles, cleanup and release, garbage collection, and the proxy cases above.
