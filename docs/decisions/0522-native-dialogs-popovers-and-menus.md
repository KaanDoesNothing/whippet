# 0522: Dialogs, popovers, tooltips and menus

**Status:** accepted, 2026-12-30. Part of [0520](0520-ui-kit-package-and-imports.md). Patterns from the WAI-ARIA
Authoring Practices (APG): dialog (modal), menu button, tooltip; the popover is a disclosure of a non-modal dialog.

## Decision

- **Dialog and Drawer** are a `<dialog>` with a title (`aria-labelledby`), an optional description
  (`aria-describedby`), a close button, the content and a `footer` slot. Buttons open and close them with the
  browser's invoker commands (`commandfor` and `command="show-modal"` or `"close"`), and `closedby="any"` lets a
  click on the backdrop close them. The browser makes the page inert, moves focus in, closes on Escape and returns
  focus to the opener, with no script. `label` renders an opening button; any other button with `commandfor` opens
  the same dialog. `open` renders `data-w-modal`, so a page or a live update can show it (decision 0272). A drawer
  is the same dialog fixed to one edge: `start` and `end` follow the writing direction, `bottom` is a sheet.
- **Popover** is a button with `popovertarget` and a `popover` panel with `role="dialog"`: light dismiss, Escape
  and focus return come from the browser. Where anchor positioning exists, the panel sits next to its button (its
  implicit anchor) and flips when there is no room; elsewhere it is centered, which is the browser's default.
- **Tooltip** renders its button (or link, with `href`) and a `role="tooltip"` text the button is described by. It
  shows on hover after 300 ms and on keyboard focus at once, stays while the pointer is over the text (WCAG
  1.4.13), and Escape hides it until the pointer or focus comes back.
- **DropdownMenu** follows the menu button pattern: Enter, Space and ArrowDown open on the first item, ArrowUp on
  the last; arrows wrap, Home and End jump, a letter moves to the next item starting with it, Escape closes with
  focus back on the button, Tab and a click outside close it. Items with `href` are links; the others are buttons
  that send `menuselect` (0528). Disabled items stay focusable, as the APG recommends, and do nothing.

## Browser support

Invoker commands, `closedby`, the popover attribute and `@starting-style` transitions are in current Chromium,
Firefox and Safari releases (Baseline 2025). Older browsers show the buttons but do not open the dialog; the docs
list this under Limits. No polyfill is shipped, to keep the kit free of runtime code.
