# 0352: The animator loads with the page's client bundle, not with the runtime

**Status:** accepted, 2026-12-30. Part of [0012](0012-animations.md); keeps the size rule of
[0273](0273-runtime-size-and-signals-note.md).

## Measured

Bun 1.5.0, minified, gzip, 2026-12-30:

| Script                                                             | Before |  After |
| ------------------------------------------------------------------ | -----: | -----: |
| browser runtime (`bench`: baseline 29,192, limit +10%)             | 29,449 | 29,681 |
| navigation script (baseline 5,279, limit +10%)                     |  5,279 |  5,497 |
| the animator alone (`src/client/animate/index.ts` and its imports) |      — | ≈3,000 |

Putting the animator into the runtime would bring it to about 32.6 kB, past the 32,111 bytes `bench:check`
allows. So the runtime only gets the hooks (`src/client/animate/hooks.ts`: about 230 bytes), and the animator
travels with the components that use it.

## How

A client module of a component with a transition imports `{ animator }` from `whippet:animate` and exports it
next to its functions. `bundleClient` resolves that specifier to `src/client/animate/index.ts`, so the page's
content-hashed bundle carries it once, however many components animate. `register()` hands the first animator it
sees to the runtime (`useAnimator`), with a host whose `evaluate(element, index)` runs a function of the element's
module, for client-valued options.

The animator imports only types from the runtime. Everything it keeps (running animations, leaving elements,
`show` states) lives in the bundle; everything the runtime keeps stays in the runtime, so the two copies of nothing
can disagree.

## Where the runtime calls it

- `setShown` (`show`): `animator.show(element, shown, toggle)`; `false` means "not mine", and the runtime toggles.
- live updates: `animator.morphing(root)` before the morph, its returned function after `connectAll`.
- Alpine morph's `updating` hook keeps the classes of a running class-based transition (`animator.classes`).
- modal dialogs: a `cancel` listener plays the leave before `close()` (decision 0354).

Pages without a bundle (no client component, no live component) have no animator and nothing to animate.
