---
title: Data table
description: "DataTable from whippet-lang/ui: sorting, filtering, paging and row selection, in the browser or through actions of a live component."
imports:
  Demo: ../../../components/Demo.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
  Example: ../../../../src/samples/ui/DataTable.whip
---

`DataTable` shows rows with sortable columns, a filter, pages and optional checkboxes. By default it does all of it in the browser; with `server`, a live component loads each page.

::Sample(name="ui/DataTable")

::Demo(label="Data table example")
  ::Example

## How it works

- **In the browser.** The rows are sent with the page once. Sorting compares numbers as numbers and text in a natural order, the filter matches any cell, ignoring case, and the pages show `pageSize` rows. Sorting goes back to the first page.
- **On the server.** With `server`, `rows` is the current page and `total` the number of matching rows. Every change sends a `tablechange` event whose `detail` is `{ sort, direction, page, query }`; a live component around the table calls an action with it and renders the next page:

::Snippet(file="examples/ui/app/components/People.whip")

- **Selection.** With `selectable`, each row has a checkbox labelled with its first column, plus one for the visible page. Each change sends `tableselect` with the selected `rowKey` values, as strings.
- Sortable headers are buttons, and the sorted column says its direction (`aria-sort`), as in the [WAI-ARIA sortable table example](https://www.w3.org/WAI/ARIA/apg/patterns/table/examples/sortable-table/). A status line gives the page and the number of rows. On a narrow screen the table scrolls sideways inside a labelled region that the keyboard can scroll.

## Options

| Prop         | Type                                                                          | Default       | Example                       |
| ------------ | ----------------------------------------------------------------------------- | ------------- | ----------------------------- |
| `id`         | `string`                                                                      | required      | `id="people"`                 |
| `caption`    | `string`                                                                      | required      | `caption="People"`            |
| `columns`    | `readonly { key: string, label: string, sortable?: boolean, numeric?: boolean }[]` | required | `columns={[{ key: "name", label: "Name", sortable: true }]}` |
| `rows`       | records of `string`, `number`, `boolean` or `null`                            | required      | `rows={people}`               |
| `rowKey`     | `string`                                                                      | `"id"`        | `rowKey="email"`              |
| `pageSize`   | `number`                                                                      | `10`          | `pageSize={25}`               |
| `selectable` | `boolean`                                                                     | `false`       | `selectable={true}`           |
| `filterable` | `boolean`                                                                     | `true`        | `filterable={false}`          |
| `server`     | `boolean`                                                                     | `false`       | `server={true}`               |
| `total`      | `number \| null`                                                              | `rows.length` | `total={result.total}`        |
| `sort`       | `string \| null`                                                              | `null`        | `sort="name"`                 |
| `direction`  | `"ascending" \| "descending"`                                                 | `"ascending"` | `direction="descending"`      |
| `page`       | `number`                                                                      | `1`           | `page={page}`                 |
| `query`      | `string`                                                                      | `""`          | `query={query}`               |

`numeric` aligns a column to the end and uses tabular figures.

## Security

With `server`, `$event.detail` comes from the browser: give the action a `t` schema, as above, and only sort by keys you know.

## Limits

- Cells are text. An interface for the rows needs an index signature (`readonly [cell: string]: string | number`), or TypeScript does not accept it as a record of cells.
- In the browser, every row is in the page. That suits hundreds of rows; use `server` for more.
