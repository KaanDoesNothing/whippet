# 0673: Tags chosen when rendering, `{expr}(attrs)`

**Status:** accepted, 2026-12-31. Builds item 4 of [0669](0669-shadcn-port-gaps.md).

shadcn/ui's `asChild` lets a Button render its child (a link, a label) with the button's classes. Whippet has no
child to merge into, but a component can render the element its caller names.

## Syntax

```whip
@import type { ElementTag } from "whippet-lang/ui"

@props
  as: ElementTag | null = null
  href: string | null = null
  ...attrs

@let tag = as ?? (href === null ? "button" : "a")

{tag}.btn(href={href} {...attrs})
  @children
```

An expression in braces in place of the tag name. It is the smallest change to the line grammar: a line could not
start with `{` before (WHIP2003), shorthand classes, the id, attributes, inline text and children work as on any
element, and the expression is written the way every other expression is. A new section or directive
(`@element`, `svelte:element`-style names) would have been longer and needed an attribute just for the tag.

## Rules

- The server chooses the tag (`$w.tag(value)`), once per render; client state cannot (WHIP3015).
- `whippet check` types the value as `keyof HTMLElementTagNameMap`; `whippet-lang/ui` exports it as `ElementTag` for `as` props.
- At render time a value that is not an element name, or names an element whose content is not escaped text or that
  changes how the page loads (`script`, `style`, `iframe`, `object`, `embed`, `textarea`, `title`, `template`,
  `noscript`, `base`, `meta`, `link`, `html`, `head`, `body` and the legacy raw-text elements), throws a
  `TypeError`: the template's escaping protects text content only.
- A void tag (`hr`, `img`, `input`, ...) is written without content or closing tag.
- Checks that look at the tag name (void content, `bind:value` on fields, `modal` on `dialog`) see a `div`.

## Port

`Button(as="label")`, `Button(as="a" href=...)`, `Badge(as="li")`. `href` still picks `a` when `as` is not given.

## Tooling

The formatter keeps the braced head as written; the ESLint tree has the expression as `WhipElement.tag`, so rules and
`no-unused-vars` see it; the VS Code grammar colours it as TypeScript.
