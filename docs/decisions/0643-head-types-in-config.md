# 0643: The `head` option's types come from `whippet-lang/config`

**Status:** accepted, 2026-12-31. Settles the `head` item of [0620](0620-public-api-audit.md).

## Decision

`head` is a top-level config key, yet `HeadOptions`, `HeadMeta`, `HeadLink` and `HeadScript` were exported only
from `whippet-lang/modules` (for `addHead`). They are now also exported from `whippet-lang/config`, where the other
config types (`DurationString`, `SizeString`, `WhippetConfig`) live. `whippet-lang/modules` keeps exporting them, so
a module that calls `addHead` imports them from the entry point it already uses. Both are the same types from
`server/head-tags.ts`.
