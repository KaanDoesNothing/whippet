# 0015: Quality-of-life helpers

**Status:** accepted, 2026-12-30. The user asked for "easy emotion tagging like emotions.joy" (clarified: emoji
shortcuts) and chose four more helpers: toasts and confirm, relative time and formats, clipboard and share, and
keyboard shortcuts. All follow `docs/conventions.md`; none adds template syntax beyond what is recorded here.

1. **Emoji** (`whippet-lang/emoji`): a typed `emoji` object (`{emoji.joy}`, `{emoji.thumbsUp}`) with completion
   in the editor, and `:joy:` shortcodes in Markdown (opt-in through `markdown.emoji`). Both render the character
   inside `<span role="img" aria-label="joy">`, so screen readers read a name, not a code point. Unknown names are
   a type error (`whippet check`) or a Markdown warning with a suggestion. Data is generated at build time from a
   pinned emoji list, so nothing ships to the browser.
2. **Toasts and confirm** (`whippet-lang/client` and the server side of actions): `toast("Saved")` from browser code,
   `dispatch("toast", …)` from actions already works and now has a built-in, accessible, animated region
   (`role="status"`, pauses on hover and focus, keyboard dismissible) enabled by `toasts: true`. `confirm(message)`
   returns a promise and shows a real `<dialog>` with focus return, replacing `window.confirm` in handlers.
3. **Formats** (`whippet-lang/format`): `relativeTime`, `date`, `number`, `currency`, `list`, `bytes`, all using the
   page's locale (i18n, decision 0290) and `Intl`; the same output on the server and in the browser; relative
   times can update live in client code.
4. **Clipboard and share**: `copy(text)` and `share({ title, url })` for handlers, with feedback through toasts and
   a fallback when the Web Share API is missing; works under the strict CSP.
5. **Keyboard shortcuts**: the existing `on:` family gains combination names (`on:keydown.window.mod.k`, where
   `mod` is Ctrl or Cmd per platform) and a `shortcuts` helper that lists registered shortcuts in an accessible
   help dialog (opened with `?`), skipping shortcuts while the user types in a field.
