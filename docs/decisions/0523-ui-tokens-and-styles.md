# 0523: Styling the kit with tokens and zero-specificity rules

**Status:** accepted, 2026-12-30. Part of [0520](0520-ui-kit-package-and-imports.md).

## Decision

- **Plain stylesheets, not `@style`.** Each component imports `styles/tokens.css` and its own stylesheet (0151).
  `@style` would scope every rule to the component's attribute, which raises specificity and does not reach the
  content a caller passes in. Each stylesheet is sent only to pages that render its component.
- **Every rule is wrapped in `:where()`**, so it has no specificity: any class of the app, a Tailwind utility
  included, wins without `!important`. Tailwind is not required and nothing in the kit depends on it.
- **Tokens** are custom properties on `:root`: `--ui-bg`, `--ui-fg`, `--ui-muted`, `--ui-surface`, `--ui-hover`,
  `--ui-border`, `--ui-accent`, `--ui-accent-fg`, `--ui-selected`, `--ui-focus`, `--ui-danger`, `--ui-backdrop`,
  `--ui-shadow`, `--ui-radius`, `--ui-gap`, `--ui-duration`, `--ui-font`, `--ui-skeleton`, `--ui-skeleton-shine`.
  Light values by default; dark values under `prefers-color-scheme: dark` unless the color mode (0464) chose
  `light`, and whenever `<html>` has the `dark` class or `data-theme="dark"`. The defaults pass WCAG AA contrast in
  both themes (checked by axe in the gallery).
- **Motion**: every transition and animation uses `--ui-duration`, which `prefers-reduced-motion: reduce` sets to
  `0ms`; the skeleton's shimmer stops.
- **Right to left**: logical properties throughout (`inset-inline-start`, `border-inline-end`, `padding-inline`),
  so the kit mirrors under `dir="rtl"`; the tab row reverses its arrow keys there.
- **No `style` attribute** anywhere, so a strict `style-src` works (a build links the stylesheets as files).
- Class names start with `ui-` (`ui-tabs`, `ui-button`, `ui-input`), so they never clash with an app's own.
