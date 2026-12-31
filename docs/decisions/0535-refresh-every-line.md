# 0535: `refresh every 30s` in `@server` polls a live component

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). **New syntax**, raised as such. Part of [0530](0530-app-helpers-script.md).

## The line

```whip
@server
  refresh every 30s
  load stats = currentStats()
```

`refresh every <n>` with `n` a whole number of seconds (`30`, `30s`), minutes (`5m`) or hours (`1h`), from one
second to one day. One line per component. The browser refreshes the component on that interval through the same
path as a push (0424): the runtime posts `{snapshot, bindings, refresh: true}`, the server re-runs the guard and the
loads and renders, and the page morphs, keeping focus and typed text.

## Why a line

The interval belongs to the component, not to a page or a handler, and the server must agree to refreshes (the
endpoint refuses `refresh: true` for components without `listen` or `refresh`). A `@server` line is in the family
conventions.md allows, reads as what it does, and mirrors `listen` (0420): push when the server knows, poll when it
does not. A literal interval keeps the browser from steering it and needs no expression typing. The words were
chosen to read as English; `poll 30s` was considered and rejected as jargon.

## Compiler and tools

- Parser: a `Refresh` declaration with `seconds`. Errors are WHIP2008 (Invalid declaration), like `listen`:
  "`refresh` needs `every` and an interval.", "`1.5s` is not an interval." (whole numbers only),
  "A refresh interval must be at least one second.", "can be at most one day (`24h`)", and
  "A component has one `refresh` line." (checker). The unknown-keyword suggestion lists `refresh`.
- Codegen: `poll: <seconds>` in the `LiveDefinition` (optional; other components compile as before). The server
  writes it on the root as `data-w-poll="<seconds>"`.
- Shadow TypeScript: nothing to type. Formatter: keeps the author's unit and normalizes spaces. ESLint parser: a
  `WhipRefresh` node with `seconds` and no children. VS Code: grammar and completion.

## Browser

The helpers script (0530) runs one timer per polling root:

- **Hidden tab or offline:** when the timer fires while `document.hidden` or `!navigator.onLine`, nothing is sent;
  one refresh goes out as soon as the tab is visible or the browser is online again.
- **Back-off:** an answered request renews the root's signed snapshot (`data-whippet`), which the script watches;
  no renewal within 35 seconds of a refresh (the runtime gives up on a request after 30) counts as a failure. A
  failure doubles the next wait, up to ten intervals or ten minutes (never below one interval); a success resets
  it. The runtime has no code for polling.
- Every answered request, a poll, a push or an action, restarts the interval, so a component that listens and
  polls is not refreshed twice in a row.

## Limits

- Each poll is a full render of the component; many visitors polling a heavy component cost server time. The
  `live.rateLimit` hook sees polls as refreshes with an empty action name.
- The interval is fixed at build time.
