---
title: Pagination
description: "Pagination from the shadcn/ui port: links between pages of results."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Pagination.whip
---

`Pagination` is a `nav` with links to the pages of a list. They are plain links, so pages work without a script and can be prerendered.

::Sample(name="shadcn/Pagination")

::ShadcnDemo(label="Pagination example")
  ::Example

Add it to your app with `whippet ui add pagination`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `isActive` marks the current page with `aria-current="page"` and the outline style.
- Read the page from the query with a `@route` schema, as `examples/shadcn` does.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `href` (PaginationLink, Previous, Next) | `string` | required | `href="?page=2"` |
| `isActive` | `boolean` | `false` | `isActive={true}` |
| `size` (PaginationLink) | a Button size | `"icon"` | `size="default"` |
| `class` | `string` | `""` | `class="w-full"` |
