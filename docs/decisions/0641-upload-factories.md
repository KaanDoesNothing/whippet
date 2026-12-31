# 0641: Upload storage factories are `diskUploads()` and `s3Uploads()`

**Status:** accepted, 2026-12-31. Settles the "two storage ideas" item of [0620](0620-public-api-audit.md);
amends [0455](0455-upload-storage-and-serving.md).

## Decision

`whippet-lang/forms` exported `diskStorage(dir)` and `s3Storage(client)`, which say where uploaded files go.
`whippet-lang/storage` is the key-value storage layer with its drivers (`fsDriver()`, `memoryDriver()`, ...). The
shared word suggested they were related. The upload factories are renamed `diskUploads(dir)` and
`s3Uploads(client)`, so "storage" in a function name means the storage layer only.

The option `uploads.storage` and the type `UploadStorage` keep their names: they describe where uploads are kept
and sit under `uploads`, so they do not compete with `ctx.storage`. Renamed in the code, tests, the file uploads
guide and `examples/site`; no aliases.
