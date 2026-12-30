# 0323: Tab wraps around inside a modal dialog

**Status:** accepted, 2026-12-30. Changes [0272](0272-client-runtime-behavior.md); found by the admin example
(milestone 7).

`showModal()` makes the page behind a dialog inert, but Tab from the dialog's last control does not go back to its
first: in Chromium focus moves to the document (and in a headed browser on to the address bar) before coming back.
The checklist asks that "the dialog traps focus", so the runtime now wraps: on Tab from the last tabbable control
of the topmost open modal (or from outside it), focus goes to the first; on Shift+Tab from the first, to the last.
Tabbable means `a[href]`, buttons, fields, `summary`, `[tabindex]` and `[contenteditable]` that are not disabled,
not `tabindex="-1"` and visible (`checkVisibility()`). Tab with Alt, Ctrl or Meta, or a Tab another handler
already prevented, is left alone. Escape and focus return are unchanged.

The todo example's dialog test now requires focus inside the dialog after every Tab and Shift+Tab (it allowed the
body before), and the admin test presses each twelve times in the edit dialog.
