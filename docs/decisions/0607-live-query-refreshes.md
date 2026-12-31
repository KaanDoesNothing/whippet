# 0607: How a live query refreshes

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0606](0606-live-queries-listen-a-model.md).

Nothing new at run time: a live query is the existing push path (0421 to 0424) fed by model events (0555).

- **Events.** After a write commits, the data layer publishes `model:<name>` with `{ event, ids }` in chunks of
  200 ids. **Never row data:** the detail reaches every subscriber's browser, and a subscriber may not be allowed
  to see the row. The ids are already public to anyone listening to the table; a model whose ids are sensitive
  sets `publish: false` and publishes a narrower topic itself.
- **Coalescing.** The stream sends at most one refresh event per 100 ms and the browser one refresh request per
  component per event, so a burst of writes costs one render.
- **Authorization on every refresh.** The refresh runs the guard, then the loads, for the current request, so a
  permission taken away (a role change, a revoked policy rule) refuses the next refresh with `403`, and rows come
  only from the component's own query.
- **Matching rows.** A refresh happens on any change to the table, not only to rows the query returns; the render
  then shows the right rows. Deciding "does this change match the query" on the server would mean running the query
  per subscriber per write, which is what the refresh already does, only for pages that are open.
- **Several components and pages** listening to the same table are refreshed together, as for any topic.
- **Several processes** need a shared broker (0425); with the default in-process broker, a write in one process
  refreshes pages connected to that process only.
