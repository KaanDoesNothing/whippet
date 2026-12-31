# 0455: Upload storage and serving

**Status:** accepted, 2026-12-30. Item 6 of [0013](0013-nuxt-parity-scope.md) (data and forms).

## Decision

- `UploadStorage`: `write(key, bytes, type)`, `read(key)` (a `Blob` or `null`), `delete`, `move`, and an optional
  `sweep(prefix, age)`. Keys are checked (`[\w.-]` parts, no `.` or `..`, at most 512 characters) before any storage
  sees them.
- `diskStorage(dir)` writes a `.part` file and renames it, and refuses paths outside `dir`. The default
  `data/uploads` under the root is refused at startup when it lies inside `public`.
- `s3Storage(client = new Bun.S3Client())` uses Bun's built-in client with a private ACL. No new dependency.
- `serveUpload(key, { name, storage, cache })`: the type from the key's extension (chosen from the bytes when the
  file was saved), `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; img-src 'self';
style-src 'unsafe-inline'; sandbox`, `Cross-Origin-Resource-Policy: same-origin`, `inline` for images and
  `attachment` for everything else with an RFC 6266 `filename*`, and `Cache-Control: private, no-cache` unless given.
  Bad keys, unknown types and missing files are `404`.

## Not the storage layer

The storage layer built at the same time (`whippet-lang/storage`) stores strings with expiry, for caches and
sessions. Files need bytes, a content type and `move`; base64 in a string store costs a third more and holds whole
files in memory per call. Uploads therefore have their own small interface; an adapter from a future binary driver
is a few lines. Raised in [0459](0459-gaps-after-forms-and-data.md).
