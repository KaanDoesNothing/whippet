---
title: "@client: browser state"
description: "@client state, store lines, show and dialog(modal): syntax, the generated browser module, islands and errors."
imports:
  Compiled: ../../../components/Compiled.whip
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

::Sample(name="reference/client")

`@client` holds state that exists only in the browser. The server renders its initial value, so the page is right before any script runs. After that, the browser changes it without asking the server.

## Syntax

`@client` comes after `@server`, if there is one, and before `@style`. It holds three kinds of lines:

- `state name = init`, or `state name: Type = init`. The initial expression runs once on the server and is sent as JSON, so it must be JSON data.
- `store name`, which names an imported [shared store](/guides/shared-stores).
- `fetch name = url`, `fetch name: Type = url` or `fetch name = url, { options }`, which loads JSON (see below).

## What runs where

- An event handler (`on:click={...}`) always runs in the browser.
- An attribute or text that mentions client state runs in the browser, and also once on the server for the first paint.
- `@if`, `@for` and `@match` on client state, a store or a fetch result run in the browser too: the server renders the first state, and the browser renders the block again when its values change. A block that is the only content of an element updates that element's children. Otherwise it gets a `div` with `display: contents` around it, except in a list, a table or a `select` (`ul`, `ol`, `menu`, `dl`, `table`, `thead`, `tbody`, `tfoot`, `tr`, `colgroup`, `select`, `optgroup`, `datalist`), where a `div` is not allowed: there the block sits between two HTML comments and nothing is added around it. Such an element that also holds an `@let` keeps the `div`.
- Everything else runs on the server only.
- A server value used in browser code is captured as JSON while the page renders. Only the exact path is captured: `user.id`, never all of `user`.

## Rendered HTML

The server writes the initial state into the page, and `hidden` on the closed panel, so nothing flashes:

::Output(name="reference/client")

## Compiled result

The server module renders the HTML above. The `data-w-*` attributes point at functions of the browser module by index:

::Compiled(name="reference/client")

The browser module holds only those functions. They are compiled ahead of time, so nothing is evaluated from strings, and a Content Security Policy without `'unsafe-eval'` works:

::Compiled(name="reference/client" part="client")

## show

`show={expr}` writes the `hidden` attribute, and the browser keeps it in step. The runtime's stylesheet makes `hidden` win over your own `display` rules. `@if` and `@for` run on the server only, so they cannot use client state: [WHIP3015](/errors/whip3015) suggests `show` instead.

## dialog(modal)

::Sample(name="reference/dialog")

A `dialog` with the bare `modal` attribute opens with the browser's `showModal()` when it is shown or inserted. Focus moves into it, the rest of the page is inert, and Escape closes it. When it closes, focus returns to the element that opened it. Add `on:close` to put the state back after Escape. A `close` event that arrives after the dialog has opened again does not run `on:close`, because the browser fires it a moment after closing. `show` on a modal dialog opens and closes it rather than writing `hidden`: a closed dialog is already hidden by the browser.

## store

::Sample(name="reference/store")

The `store` line is what lets browser code read the store and lets handlers assign its fields. Every component that names the same store shares one instance per page. See [shared stores](/guides/shared-stores).

## fetch

::Sample(name="guides/Posts")

`fetch name = url` gives the template `name.data` (the JSON, or `null`), `name.pending`, `name.error` (`{ status, message }` or `null`) and `name.refresh()`. The server runs the line while it renders a page and writes the result into the page's payload; the browser hydrates from it and fetches again when the state the URL reads changes, aborting the request it replaces. See [fetching data in the browser](/guides/fetching-data).

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `server` | `boolean` | `true` | `{ server: false }` fetches in the browser only |
| `lazy` | `boolean` | `false` | `{ lazy: true }` renders `pending` without waiting |
| `immediate` | `boolean` | `true` | `{ immediate: false }` waits for `refresh()` |
| `key` | `string` | component, name and URL | `{ key: "me" }` |
| `pick` | `string[]` | all fields | `{ pick: ["id", "title"] }` |
| `default` | the data's type | `null` | `{ default: [] }` |
| `dedupe` | `"cancel"` or `"defer"` | `"cancel"` | `{ dedupe: "defer" }` |
| `headers` | `Record<string, string>` | none | `{ headers: { "x-api-version": "2" } }` |
| `credentials` | `"same-origin"`, `"include"`, `"omit"` | `"same-origin"` | `{ credentials: "include" }` |

A block on client values may hold elements, text, handlers, bindings, `show` and transitions; components, `@html`, `@markdown`, `@children` and `@render` there are [WHIP3026](/errors/whip3026). A keyed `@for` in a block is morphed by key.

## Islands

A component with `@client` and no `@server` is an **island**. The server never re-renders it, so it may contain live components. A live component may also have `@client` state of its own, which survives every update of that component.

## Edge cases

- Names never leak between components. A child cannot read its parent's client state; pass it as a prop.
- Browser code cannot call imported functions, because they exist only on the server ([WHIP3010](/errors/whip3010)).
- Text that depends on client state needs an element of its own, so the browser can update it ([WHIP3016](/errors/whip3016)).
- URL attributes set from the browser go through the same allow list as on the server. `javascript:` becomes a link that goes nowhere.

## Errors

| Code | When |
| --- | --- |
| [WHIP3010](/errors/whip3010) | An imported function called in browser code |
| [WHIP3013](/errors/whip3013) | A name that is not available where the code runs |
| [WHIP3009](/errors/whip3009) | Assigning a fetch result, such as `posts = []` |
| [WHIP3015](/errors/whip3015) | Client state in `@let`, `@html`, props or other server code |
| [WHIP3025](/errors/whip3025) | Options of a `fetch` line that are not known names with allowed values |
| [WHIP3026](/errors/whip3026) | A component, `@html` or `@markdown` in a block the browser renders |
| [WHIP3016](/errors/whip3016) | Client text without an element of its own |
| [WHIP5005](/errors/whip5005) | A `store` line naming something that is not a store |
