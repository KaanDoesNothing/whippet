# 0745: Compressing streamed pages

**Status:** accepted, 2026-12-31. Item 2 of [0020](0020-next-wave.md). Extends [0252](0252-response-compression.md).

`compressResponse` reads a body into memory before compressing it, which would hold a streamed page (0741) until
its last chunk. Streamed page bodies are marked (a `WeakSet` of their `ReadableStream`), and for those the same
checks apply (type, `no-transform`, existing encoding, `Vary: Accept-Encoding`, weak `ETag`) without the size check,
and the body is compressed **piece by piece**: each piece is written to a `node:zlib` stream (Brotli 5, zstd 3 or
gzip 6, the per-request levels of 0252) which is then flushed, so the browser can decode the shell before the slow
content exists. Bun 1.5's `createBrotliCompress`, `createZstdCompress` and `createGzip` all flush on demand.

Flushing costs a few bytes per piece and some ratio; a streamed page has a handful of pieces. `CompressionStream`
was not used: it does not flush per piece, so the shell could stay in its buffer.

A visitor who leaves cancels the body: the compressor is destroyed and the page stream stops reading chunks.
