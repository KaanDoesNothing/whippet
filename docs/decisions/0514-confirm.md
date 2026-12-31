# 0514: `confirm()` with a real dialog

**Status:** accepted, 2026-12-30. Implements the confirm half of item 2 of [0015](0015-quality-of-life-helpers.md).

`confirm(message, { title, confirmLabel, cancelLabel, tone })` from `whippet-lang/client` returns
`Promise<boolean>`. It builds a `<dialog data-w-confirm>` with the message (and an optional heading that names it),
and two buttons in a `<form method="dialog">` whose values are `cancel` and `confirm`, opens it with `showModal()` and
resolves from `returnValue` on `close`. Escape is `false`. Focus starts on **cancel** (the safe answer, so an Enter
right after a click never confirms), and goes back to the element focused before, if it is still in the page. The
dialog is removed after it closes. `tone: "danger"` colours the confirm button.

No inline handler or style is needed: the form closes the dialog, and the styles are a constructed stylesheet (0517).
On the server it resolves to `false`. Labels default to the page's language (0517).

Not chosen: reusing the runtime's `dialog(modal)` (0273), which needs a client component in the template and state
per question.
