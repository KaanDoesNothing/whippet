---
title: The whippet command
description: "whippet dev, build, start, init, check, types, fmt, db, make, ui, console, task, jobs, flags, down, up and bench: options, exit codes and environment variables."
imports:
  Snippet: ../../../components/Snippet.whip
---

The `whippet` command comes with `whippet-lang`. Run it from a project folder, or point it at one with `--root`. `whippet --help` lists the commands, and `whippet <command> --help` (or `-h`) prints that command's usage and exits with 0.

::Snippet(file="framework/cli.sh")

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success. For `dev` and `start`: stopped with Ctrl+C or SIGTERM. |
| `1` | The command found errors: templates that do not compile or type-check, unformatted files with `fmt --check`, a failed build, or nothing to start. |
| `2` | A usage problem: an unknown command or option, a missing folder or `tsconfig.json`, or TypeScript or Prettier not installed. `whippet` without a command prints the usage and exits with 2; `whippet --help` exits with 0. |

Every command follows these codes. Its messages and summary lines start with the command, such as `whippet check: no problems in 3 .whip files.` or `whippet db: 4 migrations, 1 pending.`, so a line in a CI log says where it came from. Listings (diagnostics with code frames, file lists, tables) are printed as they are. Results go to stdout and problems to stderr.

## whippet dev

`whippet dev [--port <n>] [--root <dir>]`

Serves the project on `http://localhost:3000`, rebuilds when a file changes and reloads the open pages.

- `--port` overrides the `PORT` variable; the default is 3000. It listens on `localhost` only.
- It watches templates, Markdown, TypeScript, JavaScript, JSON, CSS and `public/`, but not `node_modules`, `dist`, `.whippet` or folders starting with a dot. A burst of changes causes one rebuild.
- Each rebuild starts the app in a fresh process with `NODE_ENV=development`, so the new code always runs and nothing is left over from the previous version. Requests during a rebuild are answered by the previous version.
- When a template does not compile or the app fails to start, pages show an overlay with each error and its code frame. It goes away by itself after the next successful rebuild.

## whippet build

`whippet build [--prerender] [--compile [--target <t>] | --static [--spa] [--without-server] | --preset vercel] [--root <dir>]`

Bundles the project into `dist/`: every template, `whippet.config.ts` and `app/server.ts` into `dist/server.js`, and a copy of `public/`. A template with errors fails the build, and `dist/` is only replaced by a build that succeeded. See [deploying](/guides/deploying).

- `--prerender` also writes every page that can be prerendered as static HTML.
- `--compile` also compiles `dist/server` (`server.exe` on Windows), one executable with the whole build inside; `--target` picks another platform, such as `bun-linux-x64`.
- `--static` writes only `dist/public`, every page prerendered, and fails with a list of the parts that need a server: `app/server.ts`, server routes, middleware, and the server routes, middleware and plugins that modules add.
- `--static --without-server` builds the static site anyway and lists each of those parts and what the site loses. GET paths listed in `prerender.routes` are still written as files. Live components always fail the build. See [static and SPA output](/guides/static-and-spa#server-parts).
- `--static --spa` writes every page as a shell whose `fetch` lines load in the browser, one shell per page with parameters, and a `200.html` fallback; it turns smooth navigation on. See [static and SPA output](/guides/static-and-spa).
- `--preset vercel` writes Vercel's Build Output API to `.vercel/output` instead of `dist/`: static files, and one Bun function for everything else. It prints a warning for each feature that cannot run in a function, and fails when the function would import a package it cannot load at startup. See [deploying to Vercel](/guides/deploying#deploying-to-vercel).

## whippet init docker

`whippet init docker [--force] [--root <dir>]`

Writes a `Dockerfile` and a `.dockerignore` for the project. Existing files are kept unless `--force` is given. See [Docker](/guides/deploying#docker).

## whippet start

`whippet start [--port <n>] [--workers <n|auto>] [--root <dir>]`

Runs `dist/server.js` with `NODE_ENV=production`. It listens on `PORT` (default 3000) and `HOST` (default `0.0.0.0`, all interfaces); `--port` overrides `PORT`. Without a build it exits with 1. `bun dist/server.js` does the same without the CLI.

`--workers` (or `WHIPPET_WORKERS`) runs that many server processes sharing the port, supervised by this one: `auto` is one per core. A crashed worker is restarted, `SIGHUP` replaces the workers one at a time, and `SIGTERM` stops them gracefully. Sharing the port needs Linux; elsewhere one worker runs. See [Scaling](/guides/scaling).

## whippet check

`whippet check [-p, --project <tsconfig.json>] [paths...]`

Compiles and type-checks every .whip file and the TypeScript around it, using the nearest `tsconfig.json` (or the one given with `-p`). Exits with 1 when there is an error; warnings alone exit with 0. When the project's `rootDirs` include `.whippet/types`, it also writes typed declarations. See [whippet check](/tooling/check). Needs `typescript`.

## whippet types

`whippet types [-p, --project <tsconfig.json>] [paths...]`

Writes a `.d.whip.ts` declaration for every .whip file into `.whippet/types`, so TypeScript files that import templates get their exact props. Run it before `tsc` when you run `tsc` on its own. Needs `typescript`.

## whippet fmt

`whippet fmt [--check] [paths...]`

Formats .whip files in place, or with `--check` only reports the ones that are not formatted. Without paths it formats the current folder. Needs `prettier`. See [formatting](/tooling/format).

## whippet db

`whippet db migrate|rollback|status|fresh|seed|new <name> [--root <dir>]`

Runs the migrations in `app/db/migrations` against the database that `app/db.ts` exports. See [database](/guides/database) and [migrations](/guides/migrations).

- `migrate` applies the pending migrations; `status` lists each one as applied, pending, changed or missing, and exits with 1 when an applied one was changed or deleted.
- `rollback` undoes the last migration with its down part; `--steps <n>` undoes more.
- `fresh` drops every table and migrates again. It refuses when `NODE_ENV` is `production` unless `--force` is given.
- `seed` runs `app/db/seed.ts`; it needs `app/db.ts` to export `defineData`. See [seeders and factories](/guides/seeders-and-factories).
- `new <name>` writes the next, empty migration file; `--ts` makes it TypeScript instead of SQL.

## whippet make:migration

`whippet make:migration [name] [--root <dir>]`

Compares the models of `app/db.ts` (`export default defineData({ ... })`) with `app/db/migrations/.snapshot.json` and writes the next migration, with a down part, for you to read before `whippet db migrate`. Without a name, the file is named from the changes. See [migrations](/guides/migrations).

## whippet make

`whippet make <kind> <name> [--force] [--root <dir>]`, or `whippet make:<kind> <name>`

Writes a page, layout, component, live component, server route, middleware, model, migration, factory, seeder, job, event, listener, notification, email, policy, task, module or test from checked templates. A listener names its event with `--event <name>`. An existing file is never replaced without `--force`: the command exits with 1 and writes nothing. `whippet make list` shows every kind, including those modules add. See [generators](/guides/generators).

## whippet ui

`whippet ui init [--base-color <name>] [--css <path>] [--force]`, `whippet ui add <names...> [--all] [--overwrite] [--yes]` and `whippet ui list`, each with `[--registry <url>] [--root <dir>]`

Sets a project up for the [shadcn/ui port](/shadcn/overview) and copies its components into `app/components/ui/`. `add` prints every file before writing, never replaces a file you changed without `--overwrite` (it exits with 1 and writes nothing), and writes files from a remote registry only with `--yes`. See [whippet ui](/shadcn/cli).

## whippet console

`whippet console [--env <name>] [--force] [--root <dir>]`

Opens a REPL with the app loaded: config, storage, the logger, `db`, the models and jobs, `enqueue`, `emit` and `runTask`. History is kept in `.whippet/console_history`. `--env production` needs `--force`. See [console](/guides/console).

## whippet task

`whippet task run <name> [--payload <json>] [--root <dir>]` and `whippet task list [--root <dir>]`

`run` runs a task from `app/tasks` in this process, with the project's storage and runtime config, without starting the server; `--payload` passes it a JSON value. It exits with 0 when the task finished and 1 when it failed. `list` shows every task. See [scheduled tasks](/guides/scheduled-tasks).

## whippet jobs

`whippet jobs work [--workers <n>] [--queue <a,b>] [--root <dir>]`, `whippet jobs list|failed [--root <dir>]` and `whippet jobs retry|flush <id>|--all [--root <dir>]`

`work` runs job workers in their own process until Ctrl+C: `--workers` is how many jobs run at once (1 to 99, default 2) and `--queue mail,default` limits them to those queues. `list` shows the running, waiting and failed jobs and `failed` only the failed ones; `retry` queues a failed job again and `flush` deletes it, one by id or every one with `--all`. The queue must be one that processes share (SQLite or Redis). See [queues and jobs](/guides/queues-and-jobs).

## whippet flags

`whippet flags list [--root <dir>]` and `whippet flags set <name> on|off|clear [--for <identity>] [--root <dir>]`

`list` shows every feature flag of `whippet.config.ts` and its override: `on`, `off`, or `rules` when none is set. `set` overrides a flag for everyone, or for one identity with `--for`; `clear` removes the override. It refuses to write to memory storage, which the running server would never see. See [feature flags](/guides/feature-flags).

## whippet down and whippet up

`whippet down [--secret <bypass>] [--retry <seconds>] [--message <text>] [--root <dir>]` and `whippet up [--root <dir>]`

Take every server process of the app down for maintenance, answering 503 with `Retry-After`, and bring it back. Health checks, static and prerendered files keep working; `/<secret>` sets a cookie that lets you through. See [maintenance mode](/guides/maintenance-mode).

## whippet bench

`whippet bench <url> [options]`

Sends HTTP load to a running app and prints requests per second, latency (min, avg, p50, p90, p99, max), status codes, failures and bytes per second. By default each connection sends its next request once the last response has been read (a closed loop); `--rate` sends on a fixed schedule instead (an open loop). See [load testing](/guides/performance#load-testing).

- `--duration <time>` measures for that long (default `10s`); `--requests <n>` measures exactly n requests instead.
- `--concurrency <n>` is the number of connections, 1 to 1000 (default 10). Above 64, Bun reopens some connections.
- `--rate <n>` sends n requests per second in total, whatever the responses do: `500`, `500/s` or `30/m`, up to 100,000 per second. Latency then runs from when each request was due, which corrects for coordinated omission, and a `Service` row shows the time from the actual send. `--concurrency` becomes the most requests in flight: a request due while all are busy waits and is counted late, and one still waiting when `--duration` ends is counted as `not sent`, a failure. The `Rate` row shows the target, the rate achieved, and both counts.
- With several distinct URLs (`--path`, `--paths-file`) a table under the main one gives each its requests, errors, p50 and p99, for up to 100 URLs. Thresholds apply to the whole run.
- `--warmup <time>` sends load first without counting it (default `1s`, `0` for none).
- `--method <name>` (default GET), `--header "Name: value"` (repeatable), `--body <text>` or `--body-file <path>` shape the request.
- `--path <path>` (repeatable) or `--paths-file <path>` (one path or URL per line) rotate through several URLs, resolved against `<url>`.
- `--follow-redirects` follows redirects; by default a 3xx is the response. `--timeout <time>` limits one request, body included (default `10s`).
- `--json` prints the report as JSON, with `rate`, `serviceTime` and `paths` (each `null` when it does not apply) and `coordinatedOmissionCorrected` (`true` with `--rate`). `--max-p50`, `--max-p90`, `--max-p99`, `--max-avg` (a time with a unit, such as `200ms`), `--max-errors <n>` and `--min-rps <n>` exit with 1 when the run misses them; with `--rate` the latency limits apply to the corrected latency. An error is a request without a response, a request not sent, or a 4xx or 5xx status.
- Only `http://` and `https://` URLs are accepted. A server that is not on this machine needs `--yes`, or an answer when run in a terminal: the command exits with 2 in a script without it. Nothing is retried.

## Environment variables

| Variable | Used by | Meaning |
| --- | --- | --- |
| `WHIPPET_SECRET` | `dev`, `start` | The secret when there is no config file, and in the config files of the examples |
| `PORT` | `dev`, `start` | The port, default 3000 |
| `HOST` | `start` | The address to listen on, default `0.0.0.0` |
| `NODE_ENV` | `dev`, `start` | Set for the app: `development` by `dev`, `production` by `start` |
