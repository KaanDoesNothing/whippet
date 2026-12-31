# 0623: Store, driver and backend factories are named `<backend><Thing>`

**Status:** accepted, 2026-12-31. Part of [0620](0620-public-api-audit.md).

## Decision

A factory that returns a pluggable backend is named after the backend first and the thing second:

| Thing                                                          | Factories                                                                        |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Session store (`whippet-lang/session`, `whippet-lang/storage`) | `memorySessionStore()`, `sqliteSessionStore(db)`, `storageSessionStore()`        |
| Account store (`whippet-lang/accounts`)                        | `memoryAccountStore()`, `sqliteAccountStore(db)`                                 |
| Storage driver (`whippet-lang/storage`)                        | `memoryDriver()`, `fsDriver()`, `sqliteDriver()`, `redisDriver()`                |
| Job queue backend (`whippet-lang/jobs`)                        | `memoryBackend()`, `sqliteBackend()`, `redisBackend()`                           |
| Email transport (`whippet-lang/email`)                         | `smtpTransport()`, `httpTransport()`, `providerTransport()`, `outboxTransport()` |
| Real-time broker (`whippet-lang/realtime`)                     | `memoryBroker()`                                                                 |

The session stores were `memoryStore()` and `sqliteStore()`, the only ones that left out the thing; with account
stores next to them, `sqliteStore` no longer said which store it was. They are renamed, with
`SqliteStoreOptions` to `SqliteSessionStoreOptions`, in the code, tests, docs, samples and the starter template.
Nothing was published, so there are no deprecated aliases (CLAUDE.md: rename cleanly in one go). Decision records
keep the names they were written with.
