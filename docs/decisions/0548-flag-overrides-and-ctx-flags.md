# 0548: Flag overrides in storage, `ctx.flags` and `whippet flags`

**Status:** accepted, 2026-12-30. Part of [0547](0547-feature-flags.md).

## Overrides

One storage key per flag, `flags:<name>`, holding `{ value: boolean | null, identities: { [id]: boolean } }`. A key
per flag keeps writes small and lets an app mount a shared driver at `flags` (0405). Setting an override reads,
changes and writes that key; two processes changing the same flag at the same moment can lose one change (the guide
says so), which is acceptable for an operator's switch.

Templates read flags synchronously (`ctx.flags.newCheckout`), and storage is asynchronous, so each process keeps the
overrides in memory. The plugin awaits `engine.ready()` before building a request's context: the first request waits
for one read of every flag's key; later requests use the copy and start a background reload once it is older than
five seconds (stale while revalidate; a failed reload keeps the old copy). The process that sets an override updates
its copy at once.

Changing overrides: `setFlag(name, value, { identity })` (`null` removes), the DevTools Flags tab (0549), and
`whippet flags list | set <name> on|off|clear [--for <id>]`. The command loads the config, opens storage through the
engine and refuses to write when flags would land in memory storage, which no server shares: it explains how to
mount a driver at `flags`.

## `ctx.flags`

An object with one getter per flag, decided on first read and kept for the request. Like `session`, `config` and
`storage`, the property is not enumerable on the context. Inside it, only flags marked `public` are enumerable, so
`JSON.stringify(ctx.flags)`, spreading, or passing it into a live component's state shows nothing else:
"never exposed to the browser unless marked public". `publicFlags(ctx)` gives the public ones as a plain object for
a `@client` section or a data attribute. Unknown names simply read `undefined`; the `Flags` type catches typos.

`renderComponent`'s test context (0442) gets `flags` and `email` too, from the app that was created last.
