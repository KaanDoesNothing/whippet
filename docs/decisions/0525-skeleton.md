# 0525: Skeleton placeholders

**Status:** accepted, 2026-12-30. Part of [0520](0520-ui-kit-package-and-imports.md).

## Decision

`Skeleton` renders `lines` text bars, or one circle or rectangle, all `aria-hidden`, plus one visually hidden
`role="status"` text (`label`, "Loading" by default), so a screen reader hears what is loading once instead of
empty shapes. It has no browser code: show and hide it with what already exists, `show={posts.pending}` around it
for a client fetch (0014) or `show={pending(save)}` for an action. Props cannot be client values, so a `pending`
prop on the component itself would not work; the docs show the wrapper.

Sizes come from the shape (no inline `width` or `height`, which a strict `style-src` would block); an app sizes a
skeleton with its own class on a wrapper.
