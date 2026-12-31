# 0587: `whippet console`

**Status:** accepted, 2026-12-30. The console of item 6 of [0017](0017-full-stack-framework.md).

`whippet console [--env <name>] [--force] [--root <dir>]` sets `NODE_ENV` to the environment, registers the `.whip`
loader, loads the config with its layers and modules and creates the engine (storage, runtime config, logger,
mailer, job queue) as the server would, without starting a server, workers or the scheduler. Then it starts
`node:repl` (supported by Bun, with top-level `await`) with these names: `config`, `storage`, `log`, `db` (the
default export of `app/db.ts`), every model exported from `app/models/*.ts` by name and as `models`, the default
exports of `app/jobs/*.ts` as `jobs` by camel-cased file name, `enqueue`, `emit`, `runTask`, and `whippet` (the
config).

- **History** in `.whippet/console_history` through the REPL's own `setupHistory`.
- **Production is refused** unless `--force`: a console runs everything typed against real data, so opening one there
  must be deliberate. The environment name is checked (`[a-z][a-z0-9-]*`).
- **Safe exit:** `.exit` or Ctrl+D stops the engine (closing storage, files and connections) and closes the database
  before the command returns.

No dependency. Not done: auto-imports of every app folder into the REPL (they are a compile-time feature of
templates, 0446); `await import("./app/...")` works.
