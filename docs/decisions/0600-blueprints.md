# 0600: Blueprints are declared with `defineBlueprints` in the `blueprints` option

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Item 3 of [0017](0017-full-stack-framework.md). Records 0600 to 0605
cover blueprints, 0606 to 0609 live queries.

## Decision

```ts
blueprints: defineBlueprints({
  data: db,
  models: { posts: { actions: ["list", "show", "create"], filters: ["status"], writable: ["title"] } },
}),
```

- **Config, not a model option.** The brief offered both. A model describes a table; whether it is reachable over
  HTTP, by whom and with which fields is an app decision, like routes and route rules, and belongs next to them in
  `whippet.config.ts`. Models stay free of HTTP and accounts concepts, and one place lists everything the app
  exposes, which is what a security review wants to read.
- **`defineBlueprints` from `whippet-lang/data`.** The plugin needs the data object, and the column names in
  `filters`, `sort`, `fields` and `writable` should be typed against each model. A plain object in the plugin
  options cannot be typed per model (the options type is not generic), so the define function is generic over the
  `defineData` models and returns a small frozen descriptor (`{ kind, plans }`), as conventions.md allows. It
  checks every name when the config is loaded, so a typo stops startup with a message that starts
  `whippet: blueprints.models.<key>`. It starts no work.
- **The path is `/api/<model key>`**, the key used in `defineData({ models })`, which is also `db.<key>`.
- No new dependency; no new entry point (`whippet-lang/data` already covers models).
