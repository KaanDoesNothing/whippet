# 0644: Browser runtime messages, guide shape and quoted files

**Status:** accepted, 2026-12-31. Settles the browser runtime item of [0620](0620-public-api-audit.md) and the
guide shape follow-up of [0626](0626-docs-navigation-and-terms.md).

## Browser runtime messages

`client/signals.ts` threw two errors that began with `Whippet: `. They now follow the runtime error style of
`docs/conventions.md`, naming the problem and the fix without a prefix:

- "A computed value depends on itself. Read other state in it, not its own result."
- "Effects kept changing each other's values for 100 rounds. Stop one from setting what another sets."

They add a few dozen bytes to the core, well inside the 10% margin of [0613](0613-runtime-core-contract.md).

## Guide shape

The 27 older guides listed in 0626 now have the conventions' shape: intro, a checked example first, then "How it
works", "Options", "Security" where relevant, and "Limits". Their topic sections became `###` subsections with the
same titles, so links to them (`#body-size`, `#health-checks`, ...) still work. Nothing was dropped; sentences
about protections moved under "Security" and gaps or "Not yet" notes under "Limits". The sessions guide's sign-in
section now follows `examples/site`, which signs in through accounts (0569), instead of the deleted
`app/pages/login.whip`. A stale note in the routing guide that pages could not set a title yet was removed.

## Quoted files

`apps/docs/lib/samples.ts` now offers as snippets every file a page quotes: `.whip` and `.sql` files under
`src/samples` (the `.whip` files are compiled and checked as samples first) and `.md`, `.sql` and `.json` files of
the examples. A page that names a missing file still stops the build.
