# 0585: `whippet down` and `whippet up` store the state where every process reads it

**Status:** accepted, 2026-12-30. Maintenance mode of item 6 of [0017](0017-full-stack-framework.md).

`whippet down [--secret <s>] [--retry <seconds|duration>] [--message <text>]` stores
`{ since, retry, secret, message }` under `maintenance:state` in the app's storage; `whippet up` removes it. The
secret is stored as its SHA-256 hash. Each server process reads the state at most once a second (0586), so every
process goes down and comes back within a second, without signals or restarts.

**Fallback file.** The flags command refuses memory storage (0548); maintenance should work in a fresh project with
no storage configured, so when the mount covering `maintenance:` is memory, both the CLI and the servers use the file
`.whippet/maintenance.json` in the project instead. It is read on demand and created only by `whippet down`, so a
server never writes anything for maintenance mode on its own. Several machines need a shared driver at
`maintenance` (documented).

Checks: the secret is 8 to 128 letters, digits, `-` or `_` (one path segment that needs no encoding); `--retry`
uses the shared duration parser; `up` takes no other option. Exit codes follow the conventions: 2 for usage, 1 when
storage fails.
