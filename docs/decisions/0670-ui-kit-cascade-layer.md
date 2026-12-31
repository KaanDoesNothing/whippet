# 0670: The UI kit's stylesheets sit in cascade layers

**Status:** accepted, 2026-12-31. Fixes the bug raised in [0669](0669-shadcn-port-gaps.md) (item 5); keeps the promise
of [0523](0523-ui-tokens-and-styles.md).

## The problem

0523 wraps every kit rule in `:where()` so that "any class of the app, a Tailwind utility included, wins". That holds
for plain CSS, but Tailwind v4 puts its utilities in the native `utilities` cascade layer, and any rule outside a
layer beats every layered rule whatever its specificity. So `KitButton` with `class="h-8"` kept the kit's height.
The shadcn/ui bridge (`kit.css`, 0653) had the same problem with its one-class rules.

## Decision

- Every stylesheet under `src/ui/styles/` starts with `@layer theme, base, components, utilities;` (Tailwind's own
  order, so the result is the same whichever stylesheet the browser reads first) and puts its rules in
  `@layer components`; `tokens.css` puts the tokens in `@layer theme`.
- `ui/shadcn/kit.css` does the same: its `--ui-*` tokens in `theme`, its rules in `components`. Within a layer its
  one-class rules still outweigh the kit's `:where()` rules, as 0653 intends.
- `ui/shadcn/sonner.css` stays unlayered: it must outweigh the toasts script's own unlayered stylesheet (0659).
- In an app without Tailwind the layers are simply empty names; the app's unlayered CSS wins over the kit, as before.
  The tokens sit in `theme`, the lowest layer, so a token the app sets anywhere (unlayered, or in any layer)
  overrides the kit default.

## Test

`examples/shadcn`'s e2e suite puts `ui-button px-3` and `ui-menu-list px-3` on a page and checks that the utilities
win (12 px padding on both, where `kit.css` and `menu.css` set 16 px and 4 px).
