# 0518: The helpers example, tests and docs

**Status:** accepted, 2026-12-30. Covers [0510](0510-emoji.md) to [0517](0517-helper-scripts-and-size.md).

- **`examples/helpers`**: a live notes list (relative times with `clock`, `confirm` before an action that dispatches a
  toast), tools (`toast`, `copy`, `share`, a `mod.k` search dialog and an `h` shortcut with `data-shortcut`), formats
  computed in the browser from client state, emoji in a template and in a Markdown page. Strict CSP, `toasts: true`,
  `markdown.emoji: true`. `whippet check` runs on it in `typecheck`.
- **`examples/helpers/test/helpers.e2e.ts`** (in `bun run e2e`): the status region and Escape; timers pausing on hover
  (Playwright's clock); confirm by keyboard with focus on cancel and back on the opener; the action's toast; copy and
  the share fallback with clipboard reads; mod+K, a single key that waits while typing, `?` and the help dialog by
  keyboard with axe; server and browser formats equal and a locale change; relative times after three minutes; emoji
  as named images with axe on both pages; no CSP violation in any test. The server runs in a child process started in
  the example's folder, so the loader reads its config (`markdown.emoji`).
- **Unit tests** (`packages/whippet/test/helpers`): the emoji table against its generator, names, values and escaping,
  WHIP3030 and WHIP6009 with positions and suggestions; every format and the locale hook; words, key names, `mod`, the
  typing rule, toast details, the scripts' server side and the helpers' server behaviour; browser-safe imports in the
  compiler. 100% of lines of the new pure modules; the DOM modules (toaster, confirm, clipboard, help dialog, registry)
  run only in Chromium, which Bun's coverage does not see. Grammar and language server (emoji completion) tests in
  `packages/vscode-whippet`.
- **Docs:** guides Emoji, Toasts and confirm, Formatting, Clipboard and share, Keyboard shortcuts; error pages
  WHIP3030 and WHIP6009 with samples (Markdown error samples now compile with `emoji: true`); the events reference
  names `mod` and `question`; the modals guide points to the built-in toasts.
