# 0370: Asset imports, and image sizes from `Bun.Image`

**Status:** accepted, 2026-12-30. Item 4 of [after milestone 9](../plans/after-milestone-9.md).

## Decision

`@import logo from "../assets/logo.svg"` in a template, or `import hero from "./hero.jpg"` in TypeScript, loads a
module whose default export is the asset's value:

- images (`png`, `jpg`, `jpeg`, `webp`, `avif`, `gif`, `svg`): an `ImageAsset`, `{ src, type, width, height, variants }`;
- other files the loader claims (`woff`, `woff2`, `ico`): an `Asset`, `{ src, type }`.

`src` is the content-hashed URL under the plugin's `path` ([0371](0371-hashed-asset-names-and-serving.md)) and is
read when used, so a plugin created after the import still decides the path. `variants` lists the resized copies
([0372](0372-resized-copies-for-srcset.md)). `whip-modules.d.ts` declares each extension, so `whippet check` and
`tsc` know the shapes.

The Bun plugin claims these extensions from every importer, `.whip`, `.md` and `.ts` alike. Unlike stylesheets
([0151](0151-styles-in-compiled-modules.md)), an image import in a `.ts` file does not need to know which page it
belongs to, and Bun's default (a path string) is of no use to a server. The browser bundles of client code do not
use the plugin, so an image imported only from `@client` code keeps Bun's default; the guide says to import it in
the template.

## How sizes are read: `Bun.Image`, no dependency

The plan asked for image handling "without a native dependency if Bun allows it". Bun 1.5 ships `Bun.Image`
(bun-types `bun.d.ts`): its own JPEG, PNG and WebP codecs, SIMD resizing, a `metadata()` that reads only the
header, EXIF orientation applied by default, and no native module to install. Three options were weighed:

1. **A pure header parser for every format, no resizing.** Small and portable, but `srcset` would need copies the
   author makes by hand.
2. **`sharp` as an optional peer, loaded on demand.** Proven, but a native install per platform that
   `whippet build --compile` and the Docker image would have to carry, and a new dependency.
3. **`Bun.Image`.** Chosen: sizes and resized copies with nothing to install and no new dependency.

`Bun.Image` reads JPEG, PNG, WebP and GIF. Two formats get a small reader in `src/assets/size.ts` instead: SVG is
text (root `width` and `height` in pixels, else the `viewBox`), and AVIF decodes only where the OS has a codec, so
its size comes from the `ispe` box every AVIF file carries. An image whose size cannot be read stops the load with
an error naming the file (for an SVG: give its `<svg>` element a viewBox): a template could not reserve its space.
These are loader errors like a missing file, not template diagnostics, so they have no `WHIPnnnn` code.

`metadata()` reports the size after EXIF orientation, which is how browsers lay a JPEG out, and resized copies are
rotated the same way (checked with a JPEG carrying orientation 6).

## Module shape

```ts
import { asset, imageAsset } from "<package>/src/assets/value.ts";
export default imageAsset("hero.3f9a0c1d2e4b5a6c.jpg", "image/jpeg", 1600, 900, [320, 640, 960, 1280]);
```

The import names `value.ts` by its path, as compiled templates name the runtime (0031), so the value module, the
loader's record and the Elysia plugin share one instance; the record and the base path also live on `globalThis`.
The generated code holds the served name only, never the source path, so a bundle does not reveal the build
machine's folders.
