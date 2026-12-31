# 0680: What the shadcn/ui port still lacks

**Status:** accepted, 2026-12-31. Follows [0669](0669-shadcn-port-gaps.md) after decisions 0670 to 0679.

## Done since 0669

Events and bindings on calls (0671), content keeping its owner (0672), `as` (0673), the UI kit's cascade layers
(0670), every component 0669 listed as not ported (0674 to 0677), the partial ones (0675, 0677, 0678), and the
registry's `cssVars` and `css` (0679).

## Still open

- **Composition as data.** Menus, ToggleGroup, Command and NavigationMenu take their items as props, not as nested
  calls (`DropdownMenuItem` inside `DropdownMenuContent`). Content passed to a component now runs in its author's code
  (0672), but a component still cannot read or enumerate the calls in its content, which shadcn/ui's composed parts
  rely on. A design for it (a component reading its children's props, or context) is a language question for review.
- **Client props.** A client component's props come from the server render. `bind:` closes the gap for one prop at a
  time (0671); passing client state as an ordinary prop is still refused.
- Not ported in full: Calendar ranges and several months, the Sidebar's icon-only mode and cookie, chart tooltips,
  the Drawer's drag, Select's open list (the platform's), promise toasts.
- `bun run check`, the docs build and the full e2e suite were not run for this change (machine memory); the unit
  tests touched, `examples/shadcn`'s and the UI kit's e2e suites, `whippet check` of the example and the docs samples,
  ESLint on the changed files and the size budget were.
