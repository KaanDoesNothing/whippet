# 0876: Database paths are relative to the project, not the working directory

**Status:** accepted, 2027-01-01. Found by the tracker dogfood app ([0025](0025-dogfooding.md) item 1, findings in
[0870](0870-dogfooding-findings.md)). Changes the default `root` of `defineDatabase` and `defineData`
([0457](0457-database-helper.md)). No syntax change, no new dependency.

## Problem

The tracker's end-to-end tests start the app in process with `createApp(await loadConfig(root))`, as the other
examples do, and run with `bun test ./examples/tracker/test/tracker.e2e.ts` from the repository's root. The first query
failed with `no such table: people`.

`defineDatabase({ path, migrations })` resolved both paths against `process.cwd()` unless `root` was given. From the
repository's root, `app/db/migrations` did not exist, so the automatic migration found nothing and said nothing, and
the SQLite file was created in the wrong folder. The create-whippet starter's `app/db.ts` does not set `root` either,
so any project run from another folder (a monorepo's test script, `bun --cwd`, a process manager) has the same silent
failure. Setting `root: import.meta.dir` is no answer: it turns off the build's copy of the migrations ([0483](0483-migrations-in-builds.md)).

## Decision

While the framework imports a project's files, it names the project, and a database defined without `root` resolves
its paths against it:

- `loadConfig(root)` imports `whippet.config.ts` inside `importInProject(root, ...)`, so a database the config imports
  (the starter's `sqliteSessionStore(database.sqlite)` and `sqliteAccountStore(database)` do) uses `root`.
- `whippet db` (including `seed`) and `whippet console` import `app/db.ts` and `app/db/seed.ts` the same way.
- The name holds only during those imports and is restored afterwards, so a later project, or a database defined
  outside them, is not affected: those keep the working directory, as before. `root` still wins when given, and the
  build's copy of the migrations (`WHIPPET_BUILT_ROOT`) is used as before.

`importInProject` and `projectRoot` live in `db/root.ts` and are not exported: an app never needs them.

## Alternatives

- **Fail when the migrations folder is missing.** A new project has no migrations yet, and the error would still not
  say why the folder was looked for in the wrong place.
- **Resolve lazily, at the first query.** The starter's session store opens the database while the config loads, so
  the first query already happens during the import.
