# 0664: `examples/shadcn` and the port's tests

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md).

- **`examples/shadcn`** is a dashboard made with `whippet ui init` and `whippet ui add --all`: stat cards, tabs with
  a selectable data table, a paged customers table, a profile form posted without JavaScript and checked by
  `defineForm`, a live invite form with a toast, an alert dialog that runs an action, a command menu (Ctrl+K) that
  switches the theme, dark mode, and a components page with every overlay and control. It runs under
  `script-src 'self'`.
- **`examples/shadcn/test/shadcn.e2e.ts`** (Playwright): axe (WCAG 2.2 AA) on every page in light and dark with
  dialogs and menus open, no sideways scroll at 360 px, no server `style` attribute, keyboard per the APG (dialog
  focus in and back, Escape, Tab never reaching the inert page; menu arrows and Escape; tabs arrows; native Space and
  radio arrows), the forms' messages and toasts, the command menu and the theme toggle. Any console error or CSP
  report fails a test.
- **`registry.test.ts`** checks the example's copies equal the registry, so the example shows the port as it is.
- **Unit tests:** `test/ui/cn.test.ts` (every group), `test/ui/shadcn.test.ts` (every component rendered: classes,
  slots, ARIA, attributes, no `style`), `test/cli/ui.test.ts` (registry parsing and limits with a fake server,
  dependency resolution, `init` and `add` on temporary projects, the built-in registry's consistency: every file
  belongs to one item and every import is a dependency; and a project made by `ui init` plus `ui add --all` passing
  `whippet check`), `test/check/component-attributes.test.ts` (0651 and 0652).
