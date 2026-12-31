---
title: Tables with search and paging
description: "A live table: search as you type, sortable columns, pages, accessible sort state, all filtered on the server."
imports:
  Callout: ../../../components/Callout.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

A live table searches as you type, sorts by column and pages through results, all filtered on the server. The query, the sort and the page are state. The rows are a load. The browser holds only the current page of rows, as HTML.

::Sample(name="guides/People")

## How it works

- `bind:value={q}` sends the query with the next action. `on:input.debounce.300ms={search()}` calls one after 300 ms without typing, and `search()` goes back to page 1.
- `sort` and `page` have plain types, not schemas: only actions change them, and `sortBy` checks its argument with `t.UnionEnum`.
- `aria-sort` on the column header tells screen readers how the table is sorted. The header holds a real button, so it works from the keyboard.
- `aria-busy={pending()}` marks the table while any action runs.
- `@empty` gives the row that says nothing matched.

::Callout(title="Morphing keeps focus" tone="note")
  Each answer replaces the component's HTML by morphing it, so the search box keeps focus, the cursor and anything typed since the request left.

### The data module

Filtering, sorting and paging happen in your own code, where a database query can do them:

::Snippet(file="guides/people.ts")

It returns the page it actually used. After a search narrows the list, `page` 5 may no longer exist; the template shows `people.page`, not the state, so the pager is always right.

### A bigger example

The admin example's users page adds a role filter, a delete confirmation in client state and an edit dialog:

::Snippet(file="examples/admin/views/Users.whip")

## Options

The table is built from ordinary template features rather than a component with options. The parts it uses:

| Part | What it does here |
| --- | --- |
| `bind:value={q}` | Sends the search box's value with the next action |
| `.debounce.300ms` | Waits for 300 ms without typing before calling the action |
| `pending()` | `true` while an action of the component runs |
| `@empty` | The content of a `@for` with no items |

## Security

Only `q` has a schema, so it is the only value the browser can set; `sort` and `page` change only through actions, which check their arguments.

## Limits

- Every keystroke that settles sends one request; the table needs the server to search.
- The browser holds only the current page of rows, so paging or sorting always asks the server.
