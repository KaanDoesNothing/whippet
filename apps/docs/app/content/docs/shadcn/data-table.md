---
title: Data table
description: "DataTable from the shadcn/ui port: sorting, filtering, paging and selection, on the UI kit's DataTable."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/DataTable.whip
---

`DataTable` sorts, filters, pages and selects rows, on the UI kit's [DataTable](/ui/data-table). shadcn/ui builds the same with TanStack Table; here it is one component.

::Sample(name="shadcn/DataTable")

::ShadcnDemo(label="Data table example")
  ::Example

Add it to your app with `whippet ui add data-table`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- It works in the browser on `rows`, or on the server with `server={true}`, sending a `tablechange` event per change. Selection sends `tableselect` with the row keys.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id`, `caption` | `string` | required | `caption="Payments"` |
| `columns` | `readonly { key, label, sortable?, numeric? }[]` | required | `columns={COLUMNS}` |
| `rows` | `readonly Record<string, string \| number \| boolean \| null>[]` | required | `rows={payments}` |
| `pageSize` | `number` | `10` | `pageSize={20}` |
| `selectable`, `filterable`, `server` | `boolean` | `false`, `true`, `false` | `selectable={true}` |
| `rowKey` | `string` | `"id"` | `rowKey="email"` |
| `total` | `number \| null` | `null` | `total={count}` |
| `class` | `string` | `""` | `class="w-full"` |
