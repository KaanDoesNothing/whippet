# 0458: Forms examples and tests

**Status:** accepted, 2026-12-30. Item 6 of [0013](0013-nuxt-parity-scope.md) (data and forms).

- `examples/site` gains `/contact`: a live component whose form also posts to `/api/contact`, with messages
  translated through `translate()`. `/users/me` gains an avatar upload: live with progress, and without JavaScript a
  multipart post to `/api/avatar`. Avatars are served by `/api/avatars/[key]` through `serveUpload` and kept in
  `.whippet/uploads`, which git ignores.
- `examples/site/test/forms.e2e.ts` (Chromium) covers both forms with JavaScript on and off: refused values kept,
  `aria-invalid` only on fields with a message, a file over 1 MB, an HTML page named `cat.png`, upload progress
  reaching the file's size, and the served avatar's `nosniff`. It is in the root `e2e` script.
- Unit tests: `packages/whippet/test/forms/forms.test.ts` (coercion, messages, the cookie round trip and tampering,
  magic bytes, names, tokens bound to the visitor and used once, storage keys, serving headers, config errors);
  `plugin.test.ts` through the plugin (the page round trip, `413`, CSRF: a cross-site or same-site form post is `403`,
  the upload endpoint's refusals); `packages/whippet/test/db/db.test.ts` with temporary databases and the CLI.
