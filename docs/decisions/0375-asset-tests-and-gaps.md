# 0375: Asset tests, the example, and what is left out

**Status:** accepted, 2026-12-30. Item 4 of [after milestone 9](../plans/after-milestone-9.md).

## Tests

- `packages/whippet/test/assets/names.test.ts`: names, the parser's refusals (traversal, encoded separators, wrong
  hash, unknown extensions, Windows trailing dots and streams) and the ladder.
- `size.test.ts`: SVG sizes from attributes and `viewBox`, AVIF `ispe`, `Bun.Image` for JPEG and PNG, errors.
- `image.test.ts`: real imports of the fixtures through the test preload, base paths, frozen values, every branch of
  `image()`.
- `serve.test.ts`: development and production serving, `304`, `HEAD`, SVG sandbox, `nosniff`, resized copies made
  once, refusals for files outside the record, links in a build output.
- `build.test.ts`: `whippet build` output (copies, precompressed SVG, no source path in the bundle), a build that
  fails on an SVG without a size, and `--static` serving every URL its page links.
- `test/deploy/compile.test.ts` fetches an asset from the single-file executable of `examples/site`, and
  `examples/site/test/same-pages.test.ts` checks the about page's images in the site and in the drop-in app.

## Example

`examples/site/app/pages/about.whip` imports a JPEG (shown with `image()` and `priority`) and an SVG logo (an `img`
written by hand from `logo.src`, `logo.width` and `logo.height`).

## Not done

- **`url()` in stylesheets** still points at `public/`; Sass, Less and Tailwind resolve their own URLs.
- **Format conversion and `<picture>`** (WebP or AVIF next to JPEG): see [0372](0372-resized-copies-for-srcset.md).
- **Blur placeholders.** `Bun.Image#placeholder()` makes a ThumbHash data URL; adding one to every import would put
  about 600 bytes into each module, so it waits for a real need.
- **Images imported only from browser code** keep Bun's default value ([0370](0370-asset-imports-and-bun-image.md)).
