---
title: Table
description: "Table from the shadcn/ui port: a styled table that scrolls sideways on narrow screens."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Table.whip
---

`Table` and its parts style a plain HTML table. For sorting, filtering and paging, use [Data table](/shadcn/data-table).

::Sample(name="shadcn/Table")

::ShadcnDemo(label="Table example")
  ::Example

Add it to your app with `whippet ui add table`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- The table sits in a container that scrolls sideways. Without a caption, give `Table` a `label`: the container becomes a named, focusable region, so keyboard users can scroll it.
- `TableHead` is a column header (`scope="col"`) unless `scope` says otherwise.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `label` (Table) | `string \| null` | `null` | `label="Invoices"` |
| `scope` (TableHead) | `"col" \| "row" \| ...` | `"col"` | `scope="row"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
