# 0678: Toast descriptions, actions and icons

**Status:** accepted, 2026-12-31. Extends the built-in toasts (0513) for the Sonner look (0659); closes the toast
item of [0669](0669-shadcn-port-gaps.md).

- `toast(message, { description, action })` and `dispatch("toast", { message, description, action })` take a second
  line and one action, `{ label, event, detail? }`. The action's button sends `event` as a `CustomEvent` on `window`
  and closes the toast, so a handler such as `on:undo.window={...}` runs it. An event name, not a function, because
  the server's `dispatch` sends JSON.
- Icons are not in the toasts script: an SVG per tone cost about 600 bytes gzipped, over the script's 10% budget.
  `sonner.css` draws Sonner's icons as a glyph in a ring before the text (`content: "✓" / ""`, hidden from
  assistive technology), in the tone's color. Apps without the port keep the plain look.
- The toasts script grew from 2,344 to 2,571 bytes gzipped (within its 10% budget).
