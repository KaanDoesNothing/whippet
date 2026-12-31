# 0529: UI kit tests, and the gaps found on the way

**Status:** accepted, 2026-12-30. Part of [0520](0520-ui-kit-package-and-imports.md).

## Tests

- `packages/whippet/test/ui/components.test.ts` renders every component on the server: ARIA structure and first
  state, no `style` attribute, and no browser root around content passed in (0521).
- `packages/whippet/test/ui/check.test.ts`: `whippet check` types the props of a kit component imported by package
  path, and reports a missing prop and a wrong value at the call.
- `packages/whippet/test/ui/paths.test.ts`: kit ids, and the `ui` module's components folder.
- `examples/ui` is a gallery with one page per widget, under `script-src 'self'`. `examples/ui/test/ui.e2e.ts`
  drives each widget's keyboard interaction as the APG describes it, checks focus, runs axe (WCAG 2.2 AA) on every
  page in the light and the dark theme with menus and dialogs open, checks that no page scrolls sideways at 360 px,
  and that reduced motion sets `--ui-duration` to `0ms`. Any console error or CSP report fails a test.

The gallery allows `'unsafe-inline'` for styles only because development inlines component styles (0152), as the
todo and admin suites do. The kit writes no `style` attribute and no inline script; the e2e suite checks the first.

## Gaps raised

1. **Slot content ownership** (0521): content passed to a component with `@client` runs in that component's
   scope. The kit works around it; apps that write wrappers will meet it.
2. **`class:name={...}`** compiles to a plain attribute named `class:name` without a diagnostic. The toggle syntax
   is `.name={...}`; a warning with that suggestion would have saved time here.
3. **`$event.currentTarget`** is the root in every handler (0272's delegated listeners). The client-state guide
   should say so and suggest `$event.target`.
4. **Interfaces as rows**: an interface without an index signature does not fit `Record<string, ...>` props; the
   DataTable docs show the index signature to add.
5. **`whippet fmt` and long handlers**: the formatter joins a multi-line `{ ... }` handler onto the attribute's
   line (`on:click={const x = ...;`, closing with `...;}`). The kit's templates are kept hand-formatted for now;
   `fmt:check` only covers the docs app.
6. **Browser support**: invoker commands, `closedby` and anchor positioning are recent (0522). No polyfill.
