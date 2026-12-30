# 0372: Resized copies for `srcset`

**Status:** accepted, 2026-12-30. Item 4 of [after milestone 9](../plans/after-milestone-9.md).

## Decision

Every imported JPEG, PNG and WebP gets resized copies at each step of a fixed ladder below its own width: 320, 640,
960, 1280, 1920 and 2560 pixels, height in proportion, in the same format (JPEG quality 80, progressive; WebP
quality 80; PNG at zlib level 9). The widths are known when the file is imported, so the value lists them and
`image()` writes `srcset` without asking the server.

- **`whippet build`** writes every copy once with `Bun.Image`.
- **Without a build** (development, tests), the server makes a copy the first time it is asked for, writes it to
  `<root>/.whippet/assets/` through a temporary name, and serves it from there afterwards; concurrent requests for
  one copy share the work.

GIF is decode-only in `Bun.Image`, AVIF encodes only with an OS codec, and SVG scales by itself, so they get no
copies. Formats are not converted (no WebP from a JPEG): that would need `<picture>` or `Accept` negotiation, and a
smaller copy in the source format already gives most of the savings.

## Why a fixed ladder

A request can only ask for widths on the ladder below the image's width, so a server without a build does a bounded
amount of work per imported image, and a crawler cannot make it resize to arbitrary sizes. Per-image widths would
need a syntax on the import (`?w=...`), which the design does not have; `image(..., { widths })` picks a subset of
the ladder instead.

## Limits

The copies are named after the source's hash, not their own bytes. A newer Bun whose encoder writes different bytes
for the same input keeps the URL; the image looks the same, so a browser holding the old copy is still right.
