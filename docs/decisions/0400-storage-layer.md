# 0400: A storage layer with mountable drivers

**Status:** accepted, 2026-12-30. Implements part of item 1 of [0013](0013-nuxt-parity-scope.md).

## Decision

`whippet-lang/storage` is key-value storage of JSON values. Keys are strings with `:` between segments; `/` and
`\` are read as `:` and empty segments are dropped, so `cache/pages//home` and `cache:pages:home` are one key.
`get`, `set(key, value, { ttl })`, `has`, `remove`, `keys(base?)`, `clear(base?)` and `at(base)` (a view under a
prefix) are the whole interface. `keys()` returns keys relative to the storage it is called on, sorted.

Drivers implement a smaller contract (`StorageDriver`): strings in and out, an absolute expiry in milliseconds,
prefix listing and clearing. JSON, key normalization and mounting live above them, so a custom driver is six small
functions. Drivers are mounted at key prefixes; the longest mount wins and `""` takes the rest. A key left in a
parent driver from before a mount was added is hidden by that mount when listing.

`set` refuses values that are not JSON (functions, `undefined`) with a `TypeError` that says to use `remove()`.

## Why not unstorage

Nitro's storage is `unstorage`. Its API is larger than Whippet needs, and it would be a new dependency for code that
fits in a few hundred lines on Bun's built-ins (`bun:sqlite`, `Bun.RedisClient`, `node:fs`). The method names follow
the plain-verb convention of `docs/conventions.md` (`get`, not `getItem`).
