---
title: Coming from Pug
description: "Whippet's markup is close to Pug's. What stays the same, what changes, and what Pug does that Whippet does not."
imports:
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

Whippet's markup borrows from Pug: indentation, `tag.class#id`, attributes in parentheses, `|` text lines and `p.` text blocks. If you write Pug, you can read Whippet already.

```jade
nav#main(aria-label="Main")
  a.home(href="/") Home
  if user.admin
    a(href="/admin") Admin
p Hello, #{user.name}!
ul
  each item in items
    +item(item)
  else
    li Nothing yet.
```

The same in Whippet:

::Sample(name="coming-from/pug")

::Output(name="coming-from/pug")

The Pug above is shown for comparison and is not checked. The Whippet is compiled, type-checked and rendered when this site is built.

## The same

- Indentation nests elements. `.card` is a `div` with a class, `#main` one with an id.
- `|` starts a text line, and `p.` starts a text block.
- Attributes go in parentheses. A bare attribute such as `required` is `true`.

## Different

| Pug | Whippet | Why |
| --- | --- | --- |
| `#{expr}` and `= expr` | `{expr}` | One way to write a value, in text and in quoted attributes. |
| `if`, `each`, `case` | `@if`, `@for`, `@match` | Directives start with `@`, so a tag named `each` is still a tag. |
| `mixin` and `+name` | Components: one file each, or `@component` in the file | Components have typed props, checked by [whippet check](/tooling/check). |
| `extends` and `block` | [Layouts](/guides/layouts) with `@children`, and `@slot` | A page does not name its layout; the folder does. |
| `include` | `@import` a component | Imports are ES imports, so editors follow them. |
| `!=` and `!{}` | `@html` | Raw output is one directive, easy to find, and [linted](/tooling/eslint/no-raw-html). |
| `- var x = 1` | `@let x = 1` | Code lines are expressions with names, not statements. |
| Commas between attributes allowed | Spaces only | One way to write them, so the formatter has nothing to choose. |
| Tabs or spaces | Two spaces; a tab is [WHIP1001](/errors/whip1001) | |

## What Whippet adds

- **Types.** Props, loads and expressions are TypeScript, checked with `whippet check`.
- **Escaping by context.** Text, attributes, URLs and styles each get their own escaping, and `javascript:` URLs are blocked.
- **Errors with codes**, a line, a column and a code frame, for every mistake the parser can find in one run.
- **Live components.** [@server](/reference/server) and [@client](/reference/client) make parts of a page interactive without an API.

## What Pug does that Whippet does not

- Pug runs on Node, in many frameworks, and is mature and widely used. Whippet is an experiment and runs only on Bun with Elysia.
- Pug has filters (`:markdown-it`), multi-line JavaScript blocks and `&attributes`. Whippet has [@markdown](/reference/markdown) and `{...spread}`, but no filters and no statement blocks.
- Pug's `block append` and `prepend` have no equivalent; use named slots.
