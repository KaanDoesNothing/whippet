# 0515: `copy()` and `share()`

**Status:** accepted, 2026-12-30. Implements item 4 of [0015](0015-quality-of-life-helpers.md).

- **`copy(text, { message })`** writes with `navigator.clipboard.writeText` when the browser has it (secure contexts),
  and otherwise, or when it is refused, through a read-only `<textarea>` placed off screen through the CSSOM and
  `document.execCommand("copy")` (deprecated, but the only fallback). It restores focus, shows "Copied" (or the
  message; `false` for none) or an error toast "Could not copy", and resolves to whether it worked.
- **`share({ title, text, url }, { message })`** calls `navigator.share` when present and `canShare` allows the data;
  an `AbortError` (the visitor closed the sheet) is `"cancelled"`. Without the API, or when it refuses, it copies the
  URL (else the text, else the title) and shows "Link copied". It resolves to a `ShareResult`:
  `"shared" | "copied" | "cancelled" | "failed"`.

Both do nothing on the server (`false`, `"failed"`). Feedback uses the toast region of 0513, whether or not `toasts`
is on.
