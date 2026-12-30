# 0113: Static files from `public/`

**Status:** accepted, 2026-12-30. Part of [0004](0004-full-framework-scope.md).

`whippet({ public: "./public" })` serves files as they are, from an `onRequest` hook: a public file wins over
routes, as in Nuxt, and costs one `realpath` and `stat` per `GET` or `HEAD` request. No directory listings and no
`index.html` lookup; anything that is not a regular file falls through to the routes (and so to the 404 page).

A request path maps to a file only when it is safe, checked in `src/router/static.ts`:

1. The pathname is split on `/` and each segment is percent-decoded on its own, so `%2f` and `%5c` cannot create
   separators; a malformed escape refuses the request.
2. A decoded segment is refused when it is empty, starts with `.` (so `.`, `..` and hidden files such as `.env`), or
   contains `/`, `\`, `:` (drive letters and NTFS streams), NUL or another control character, or ends in `.` or a
   space (Windows drops those, so `secret.txt.` would open `secret.txt`).
3. The joined path must lie inside the directory, and so must its real path after symbolic links.

The directory's own real path is resolved at startup, so a missing `public` directory stops the server.
Tests cover each case, including encoded traversal and a symbolic link pointing out (skipped where Windows does
not allow creating one). Caching headers are left to a later milestone.

Amended by [0201](0201-hardening-fixes.md): the real path below the directory must not contain a hidden name either,
which stops Windows 8.3 short names (`ENV~1` for `.env`) and links to hidden files.
