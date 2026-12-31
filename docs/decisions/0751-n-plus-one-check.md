# 0751: The N+1 check

**Status:** accepted, 2026-12-31. Part of [0750](0750-data-performance.md).

## Decision

- **What counts.** Within one request, the same statement shape run with **five or more different value lists**.
  The shape is the SQL text with `$n`/`?` as `?` and any list of placeholders as `(?…)`, so `IN` lists of any
  length are one shape. Only `SELECT`, `WITH` and `INSERT` are checked; statements without values never count (the
  same query repeated with the same values is a cache question, not N+1). Each shape is reported once per request,
  when it reaches the threshold; its `count` keeps growing afterwards (the DevTools show the final number).
- **Where it is noted.** In the data layer, not the driver: the query builder knows the model and the columns its
  conditions compare (read from the `ident` parts of its `where` fragments), so it can suggest a relation. Raw SQL
  (`db.sql`, `db.query`) is noted without that and gets generic advice.
- **The advice.** For a lookup by a foreign key, the `hasMany`/`hasOne` relation with that key
  (`db.users.with("posts")`); for a lookup by primary key, every `belongsTo` that targets the model
  (`db.posts.with("author") or db.profiles.with("user")`); otherwise `db.posts.where({ title: [...values] })`. A loop
  of inserts suggests `insertMany`. Models are named by the keys the app gave them in `defineData`.
- **The place.** The first stack frame outside Whippet's own `src/` (Bun gives async frames), relative to the
  project: an `@route` load in a `.whip` file shows as that file and line. Taken only when a problem is reported.
- **Where it goes.** In development (the plugin outside production and outside `bun test`): a `warn` record through
  the app's logger, and the last 50 problems in the DevTools `data` section, shown in a new **Data** tab and under
  **Problems**. The Data tab can be cleared.
- **Tests.** `expectNoNPlusOne(fn, { threshold })` runs `fn` with the check on and throws one error listing every
  pattern. Requests handled inside it (`app.handle`, `callAction`) get their own scope that reports to the test, so
  one query in each of six requests is not N+1.

## Cost in production

`checking()` is one comparison of two module variables, made before a statement is rendered into a hint; with the
check off no hint, key, shape or stack is built. The plugin's request hook returns at once unless the check is on or
a data object has replicas (0754).

## Not chosen

- **Counting identical statements** (same values): repeated lookups of the same row are better handled by
  `cached()`, and flagging them would make the warning noisy for code that is not a loop over rows.
- **A config key** to turn the check off: it only runs in development and costs nothing in production; a threshold
  option can be added if five proves wrong in practice.
- **Lazy-loading detection** as in ORMs with lazy relations: Whippet has no lazy loading (0550), so a loop of explicit
  queries is the only shape N+1 can take.
