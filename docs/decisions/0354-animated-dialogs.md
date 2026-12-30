# 0354: Animated modal dialogs

**Status:** accepted, 2026-12-30. Part of [0012](0012-animations.md); extends [0272](0272-client-runtime-behavior.md)
and [0323](0323-modal-tab-wraps.md), which are otherwise unchanged.

- **Opening** (with `show`, or inserted by a live update): `showModal()` first, then the enter, with the
  `::backdrop` fading on the same timing (`pseudoElement: "::backdrop"`).
- **Closing with `show`:** the leave plays while the dialog is still modal, then `close()`.
- **Escape:** the runtime listens to `cancel` on each modal it opened. Unless a handler already prevented it
  (`on:cancel.prevent`, which runs first on the component's root) or the browser made it not cancelable (Chromium
  allows keeping a dialog open only once without a new user activation), it prevents it, plays the leave and then
  calls `close()`, so `on:close` handlers run as before.
- **Removed by a live update:** a removed modal stops being modal. It is put back (0353), marked `inert` so
  `showModal()` moves no focus, shown modally again so it fades out on top with its backdrop, then removed; focus
  returns to the opener through 0272's removal path.
- `form method="dialog"` closes at once: the browser closes the dialog before any event the runtime could delay.
