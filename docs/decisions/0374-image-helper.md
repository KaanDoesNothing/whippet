# 0374: `image()` from `whippet-lang/image`, not a built-in component

**Status:** accepted, 2026-12-30. Item 4 of [after milestone 9](../plans/after-milestone-9.md).

## Decision

`whippet-lang/image` exports `image(asset, options)`, which returns the attributes of an `<img>`:

```whip
@import { image } from "whippet-lang/image"
@import harbour from "../assets/harbour.jpg"

img({...image(harbour, { alt: t("about.photo"), sizes: "(min-width: 48rem) 48rem, 100vw", priority: true })})
```

- `src`, `alt`, and `width` and `height` from the image (or `options.width`, height in proportion), so the page
  does not shift while the image loads;
- `srcset` over the resized copies plus the original, and `sizes` (default `(max-width: Wpx) 100vw, Wpx`, from the
  drawn width), when the image has copies;
- `loading="lazy"` and `decoding="async"`, or, with `priority: true`, `loading="eager"` and `fetchpriority="high"`
  for the one image that is the largest thing on first view;
- `widths` limits `srcset` to some steps of the ladder.

Attributes written next to the spread (`class`, `style`) are added as usual.

## Why a helper

A built-in `Image` component would need a tag the template language does not have, or a component shipped as a
`.whip` file in the package with props the author must look up. The design rules out new syntax, and spreading
attributes is already part of it (the brief's `({...attrs})` row). A function also works in TypeScript, for server
routes that return image URLs.

## `alt` is required

`ImageOptions.alt` is a required `string`, so `whippet check` and `tsc` report a call without it (WHIP5001, with
TypeScript's message), and `image()` throws at runtime for a caller without types. `alt: ""` marks a decorative
image. The `img-has-alt` lint rule keeps covering `img` elements written by hand, such as
`img(src={logo.src} alt="Logo")`; it does not report an element with a spread, because the spread may hold `alt`,
which `image()` always does.
