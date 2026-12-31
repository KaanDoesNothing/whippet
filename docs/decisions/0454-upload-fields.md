# 0454: Upload fields, types from bytes, safe names

**Status:** accepted, 2026-12-30. Item 6 of [0013](0013-nuxt-parity-scope.md) (data and forms).

## Decision

- `upload({ maxSize, types })` is a `t.String({ maxLength: 2048 })` carrying an `x-whippet-upload` keyword. TypeBox
  ignores the keyword; forms read it. As a string it fits a live state or argument (a token,
  [0456](0456-live-uploads.md)); in a multipart post the value is a `File`.
- The app's `uploads.types` is the allow-list of the whole app; a field may only narrow it (a wider field throws when
  checked). A live upload reaches the endpoint before any field is known, so this keeps both paths accepting the same
  files.
- **Size before bytes:** `blob.size` against the limit first, then only the first 4 KB are read to find the type.
- **Types from magic bytes:** PNG, JPEG, GIF, WebP, AVIF, PDF, ZIP, MP3, WAV, Ogg, MP4 and WebM by signature; text is
  valid UTF-8 without NUL bytes that does not start like markup (`<html`, `<script`, `<svg`, `<?xml`, `<!--`, any
  tag). CSV counts as text when allowed. SVG and HTML cannot be allowed: both run scripts.
- **Names are for display only:** path parts, control and bidirectional override characters, characters and names
  Windows reserves are removed; at most 100 characters; the sent extension is replaced by the real type's. Storage
  keys are random (`<uuid><ext>`, with an optional prefix).
- Elysia's `t.File` checks the browser's `Content-Type` claim; it stays usable in plain Elysia routes, but forms do
  not use it.
