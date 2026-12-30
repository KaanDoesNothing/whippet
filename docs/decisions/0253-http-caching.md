# 0253: ETag, Last-Modified and Cache-Control for files

**Status:** accepted, 2026-12-30. Item 5 of [after milestone 9](../plans/after-milestone-9.md).

## Decision

`fileResponse` in `src/server/cache.ts` answers for a file that its caller has already found and checked
(`staticFiles` for `public/`, `prerenderedFiles`, extracted stylesheets). It adds:

- **`ETag`**: weak, `W/"<size in hex>-<64-bit content hash>"` (`Bun.hash`). Weak because one value covers every
  encoding of the file. The hash is kept per path while size and modification time stay the same, so a file is
  read for hashing once, not on every request.
- **`Last-Modified`** from the file's modification time.
- **`304 Not Modified`** for `GET` and `HEAD` when `If-None-Match` matches (weak comparison, lists and `*`), or,
  only when there is no `If-None-Match`, when `If-Modified-Since` is not older than the file (to the second).
- **`Cache-Control`**: `public/` uses `http.publicCacheControl`, default `no-cache` (keep, but revalidate every
  time; names in `public/` carry no hash, so a long lifetime would serve stale files after a deploy). Prerendered
  pages use `no-cache`. Content-hashed stylesheets and the browser runtime keep
  `public, max-age=31536000, immutable`.
- **Encoding**: the precompressed variant `<file>.br`, `.zst` or `.gz` when one exists, is a regular file (`lstat`,
  so a symbolic link is never followed) and is at least as new as the file; otherwise files up to 1 MiB are
  compressed per request at fast levels. `Range` requests get the plain file, so byte offsets stay meaningful.

Path checks are unchanged: `fileResponse` only runs after the traversal, hidden-file and real-path checks of
0113, 0165 and 0201 accepted the path.
