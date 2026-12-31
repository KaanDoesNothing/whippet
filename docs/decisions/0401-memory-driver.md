# 0401: The memory driver is bounded

**Status:** accepted, 2026-12-30.

The memory driver is the default for every mount. It is a `Map` in insertion order, re-inserted on every read, so the
first key is the least recently used one; past `max` entries (10,000 by default) that key is dropped. Expired entries
are removed when they are read or listed.

A bound matters because cached pages are keyed by query string: without it, requests for `/?a=1`, `/?a=2`, ... would
grow memory without limit. `max` is an option of the mount: `storage: { cache: { driver: "memory", max: 500 } }`.
Sessions kept in memory are a development setup; a production app keeps them in SQLite or Redis.
