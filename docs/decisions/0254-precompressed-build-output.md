# 0254: Precompressed files in `whippet build`

**Status:** accepted, 2026-12-30. Item 5 of [after milestone 9](../plans/after-milestone-9.md).

## Decision

After prerendering, `whippet build` runs `precompressDir` (`src/cli/precompress.ts`) on the staged `public/`
(copied static files and prerendered pages) and on the extracted stylesheets. Every compressible file of at least
1 KB gets `.br` (Brotli 11), `.zst` (zstd 19) and `.gz` (gzip 9) siblings; a variant that would not be smaller is
not written, and files that are variants already are skipped. The build logs how many files got variants.

`whippet start` then serves those bytes without compressing anything per request ([0253](0253-http-caching.md)),
and a static host that understands precompressed files (nginx `gzip_static` and `brotli_static`, Caddy
`precompressed`) can serve `dist/public` the same way.

## Why

Brotli 11 is about 12 times slower than Brotli 5 (2.2 ms against 0.18 ms for a 70 KB page) for 11% fewer bytes:
too slow per request, and free once at build time.
