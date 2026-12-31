# 0575: The `jobs` option, startup imports and `whippet jobs`

**Status:** accepted, 2026-12-30.

`jobs: true | false | { backend, path, url, workers, queues, pollInterval }` in `whippet.config.ts`. `backend` is
`"memory"` outside production and `"sqlite"` in production unless set; a backend object is accepted for custom
stores. Bad values stop startup with `whippet: jobs.<key>: ...`.

At startup the engine imports every file of `app/jobs`, `app/listeners` and `app/notifications` (by the task
scanner's rules: subfolders, no `_` files, no files with two dots), so workers in any process know every job, and
listeners are registered before the first `emit`, which waits for the imports. `whippet build` bundles these files
like tasks.

`whippet jobs work [--workers n] [--queue a,b]` runs workers without the server and stops gracefully on SIGTERM or
SIGINT; `list`, `failed`, `retry <id>|--all` and `flush <id>|--all` show and fix the queue. They refuse a memory
queue with a message naming the option, since that queue lives inside the server. Exit codes follow
conventions.md.
