# 0443: `callAction` goes through the real endpoint

**Status:** accepted, 2026-12-30. With [0442](0442-test-utilities.md).

`callAction(app, target, name, args, { as, bindings })`:

- `target` is a page path (its first live component), `{ page, component }` (by id, name or `#Local` name), or an
  earlier result (its new snapshot), so a test continues as the browser does.
- `as: session` signs the visitor in first. The snapshot is then taken from a real render of the page for that
  visitor, so its identity, build id and expiry are genuine; nothing is signed by the helper.
- The action is posted to the configured action path (`path`, default `/_whippet`) with the runtime's JSON body,
  through `app.fetch`, so origin checks, guards, argument schemas, rate limits and identity checks all run.
- The result: `status`, `view` (the new HTML with the query API), `snapshot`, `component`, `state` (decoded from the
  new snapshot, or the old one on failure), `events`, `errors`, `redirect`, `error` and `reload`.

Rejected: calling the component's action function directly. It would skip the guard, the schemas and the snapshot
checks, which are what a test of an action should cover.
