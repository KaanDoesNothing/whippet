# 0045: Playwright and axe for docs accessibility checks

**Status:** accepted, 2026-12-30

## Decision

Two root dev dependencies, pinned exactly: `playwright` 1.66.1 and `@axe-core/playwright` 4.14.1.
`apps/docs/a11y.ts` serves the built site and, for every page, in light and dark mode at 360 px and 1280 px:

- runs axe with the WCAG 2.0, 2.1 and 2.2 A and AA rules;
- fails on horizontal scroll at 360 px;
- tabs through the page and checks that the skip link comes first, that the navigation (or its "Pages"
  toggle on small screens), search, theme toggle and every copy button are reachable, and that every stop has a
  visible focus outline and is on screen;
- checks that the project status banner still says Whippet is an experiment made out of curiosity about AI.

It also checks the theme toggle, the `/` search shortcut and the small-screen pages menu from the keyboard.
`bun run docs:a11y` runs it, and `bun run check` runs it after `docs:build`. It is a plain Bun script, not a
`bun test` file, because it needs Chromium and a fresh build; the unit run stays browser-free.

## Why

The brief names Playwright for browser tests and asks for the docs to be checked with axe and tested with a
keyboard. axe-core is the standard rules engine for automated WCAG checks, and `@axe-core/playwright` is its
maintained Playwright binding. The `playwright` library (not `@playwright/test`) is enough for one script and
runs under Bun, so there is no second test runner.

The first run found code colors below AA contrast in Shiki's `github-light` and `github-dark` themes, so the docs
moved to `github-light-default` and `github-dark-default` (see 0042).

## Consequences

- Chromium must be installed once per machine and in CI: `bunx playwright install chromium`.
- `bun run check` takes about 40 seconds longer.
- axe finds roughly a third of WCAG problems. Screen reader testing and human review are still needed.
