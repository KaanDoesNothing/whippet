# 0150: How `@style` scopes a stylesheet

**Status:** accepted, 2026-12-30. Implements decision 2 of [0005](0005-styles-and-preprocessors.md) (scoped by
default, as in Svelte).

## The attribute

Every component with a non-empty scoped `@style` section gets one attribute, `data-w-` followed by seven base-36
characters of the FNV-1a hash of its component id (`app/components/Card` gives the same attribute on every machine
and in every build, decision 0003). The attribute is bare (`<div data-w-0k3x9ab class="card">`), written right
after the tag name of **every element in the file**:

- elements of the file's local `@component`s: one file is one scope;
- content the file passes to another component as `@children` or a slot: it is written here, so it is styled here
  (Svelte does the same);
- **not** the elements of child components, their root included. A child is styled by its own `@style`; a parent
  reaches into it with `:global(...)`, a class prop or a custom property. Vue's "child root gets both attributes"
  rule was not taken: it makes a component's look depend on who renders it.
- **not** `html`, `head`, `body`, `meta`, `link`, `title`, `script`, `style` and `base`: there is one document
  element of each kind per page, and head elements are never styled.

Files without a scoped style write no attribute, so existing output is unchanged.

## Selectors

Every compound selector gets `[data-w-…]` before its first pseudo-class or pseudo-element:
`.card h2:hover::after` becomes `.card[a] h2[a]:hover::after`. Every compound, not only the last one (Vue), so
`.card p` cannot match a `p` of a child component that happens to sit inside a `.card`.

- `:global(x)` is replaced by `x` and that compound is not scoped. `.card :global(a)` styles every link inside
  the card. Only the functional form exists; Svelte's block form (`:global { ... }`) is not supported.
- `:root`, `html` and `body` compounds are left alone (they never carry the attribute, see above).
- A compound containing `&` (CSS nesting) is left alone: it refers to the parent rule, which is already scoped.
  Other compounds of nested rules are scoped as usual.
- `*` alone becomes the attribute selector; arguments of `:is()`, `:where()`, `:not()` and `:has()` are not
  rewritten: they filter an element that is already scoped.
- `@media`, `@supports`, `@container`, `@layer`, `@scope`, `@document` and `@starting-style` blocks are walked
  like the surrounding level. `@font-face`, `@page`, `@property`, `@counter-style`, keyframe blocks and unknown
  at-rules are copied as written. `@charset` is dropped.
- `@keyframes name` becomes `name-<hash>`, and `animation` / `animation-name` declarations (with vendor prefixes)
  of the same section that name it follow. Two components can both have `appear`. Global keyframes go in a global
  section or a stylesheet file.
- `@import` is WHIP3006: a page's stylesheet is assembled from many sections, and `@import` only works at the top
  of a stylesheet.

`@style global` runs the same walk without rewriting, so structural errors are reported the same way, and removes
`:global()` wrappers.

## Why a small walker and not Lightning CSS

Bun bundles CSS with Lightning CSS, but exposes it only through `Bun.build` on files: no API to transform a
string, and no hook to rewrite selectors. The compiler must stay pure (no file access) and synchronous. So
`compiler/style/` holds a structural walker (strings, comments, escapes and bracket nesting; rules, at-rules and
declarations) and a selector rewriter; values are never tokenized and are copied as written. It runs on plain CSS,
after Sass, Less and PostCSS, so it never meets preprocessor syntax. Its tests cover each selector form above.
