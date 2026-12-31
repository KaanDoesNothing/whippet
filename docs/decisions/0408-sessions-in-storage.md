# 0408: Sessions in storage

**Status:** accepted, 2026-12-30. Extends [0101](0101-session-stores.md).

`storageSessionStore(storage | () => storage)` is a `SessionStore` over any storage: each session under its id
(already the SHA-256 of the token, base64url, so no `:` or `/`), with a TTL equal to the session's remaining
lifetime; an expired session reads as missing even before its driver drops it. The function form lets
`whippet.config.ts` name `storage("sessions")` before the plugin has created the storage. Redis and file sessions
then need no store code of their own.
