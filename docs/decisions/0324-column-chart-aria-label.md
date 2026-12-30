# 0324: The brief's chart columns put aria-label on a div without a role

**Status:** open, raised 2026-12-30. Milestone 7 (the admin example). Needs a decision on the brief.

`examples/admin/views/components/ColumnChart.whip` gives each column band
`.band(tabindex="0" aria-label="{month}: {amount}")`. A `div` has the generic role, on which ARIA 1.2 prohibits
`aria-label`, so axe reports `aria-prohibited-attr` (WCAG 4.1.2) on every band of the overview, and some screen
readers announce the focused column with no name. The brief's view files are kept verbatim, so the example is not
changed.

The admin tests run axe with WCAG 2.2 AA tags on every page in both color schemes and leave out exactly this:
`aria-prohibited-attr` on elements whose HTML starts with `<div class="band"`. Any other problem, or this one on
any other element, fails. The data stays available to everyone through the chart's "Show as table", which the
tests open from the keyboard.

**Proposed fix to the brief:** `.band(role="img" tabindex="0" aria-label=...)`, after which the exception in
`examples/admin/test/admin.e2e.ts` (`axeProblems`) is removed.
