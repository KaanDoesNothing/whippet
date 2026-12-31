# 0640: The error hook is `onError`

**Status:** accepted, 2026-12-31. Settles the `log` item of [0620](0620-public-api-audit.md).

## Decision

The config key that receives each server error with the id shown to the visitor, `(error, id) => void`, was `log`.
Next to `logging` (0583), which configures the logger's channels, two keys named for one concern invited the wrong
one. It is renamed `onError`. `logging` stays the logging config, and the default `onError` still writes an `error`
record through the `logging` channels with the id as `requestId`.

```ts
export default defineConfig({ onError: (error, id) => reportToTracker(error, { id }) });
```

Nothing is published, so there is no alias: `log` is no longer a key. The rename covers the plugin's options type,
its TSDoc, the tests, the docs sample config, the configuration guide and reference, and the guides that named the
option (error pages, existing app, server routes). Internal plumbing that passes the hook along (`LiveConfig.log`,
`apiError`'s `log`) keeps its name: it is not public.
