# Milestones 6 to 9 plan

## Milestone 6: client state (the brief's milestone 4)

**Build:** `@client`, captures, `show`, `pending`, modals, events. **Done when:** all handler rules are tested,
including that no full object is ever captured.

- `@client` state and islands (a component with only `@client` may contain live components); names never leak
  between nested components.
- Where code runs, by scope analysis on the real syntax tree: handlers run in the browser; attributes and text
  that mention client state or `pending` run there; everything else on the server. Server values used in
  browser code are captured as JSON constants of the exact path only.
- `on:event` with every modifier from the brief, `$event`, several statements; `bind:value` and
  `bind:checked`; `show` rendered correctly on the server; `pending()`; `dialog(modal)` with focus return.
- Shared client stores (decision 0009): `store(name, initial, { persist })` in `whippet-lang/client`, used through
  a `store name` line in `@client`, shared by every component on the page and kept across morphs.
- Compile errors: assigning server state in a handler, calling an imported function in browser code, client
  state in `@server` or in server-only control flow (suggest `show`), binding to state without a schema.

## Milestone 7: the complete admin example (the brief's milestone 5)

**Done when:** every item in the brief's admin checklist passes in Playwright: sign-in without JavaScript,
roles enforced for pages and actions, session or role loss on the next action, search keeps focus on a slow
connection, sorting with filters and paging, the dialog's focus trap and Escape, field errors keep input, the
user id cannot be changed, no self-deletion or self-demotion, concurrent order changes, and 360 px, keyboard
and dark mode on every page. The brief's files stay as written; a cookbook variant uses `whippet-lang/auth`.

## Milestone 8: tooling and starters (the brief's milestone 6)

**Done when:** a new user can finish the tutorial from an empty folder, and `bun run check` is clean.

- Remaining lint rules and per-rule pages with checked examples; formatter support for `.md`.
- Full docs per the brief's list: guides, reference generated from TSDoc, concepts with an interactive
  walkthrough, a playground (template in, HTML, syntax tree and generated code out), "Coming from" pages,
  cookbook with the admin tour, contributing, `llms.txt` and a Markdown version of every page, search.
- `create-whippet` with the minimal, content and app templates (0004), VS Code extension with diagnostics,
  `whippet-lang-oauth` (0006).

## Milestone 9: signals runtime (the brief's milestone 7)

**Done when:** the same browser tests pass under a Content Security Policy without `unsafe-eval`, with no
template changes. The compiler emits handler and expression functions ahead of time; a small signals-based
runtime replaces Alpine and morph; runtime size is tracked by the benchmark.
