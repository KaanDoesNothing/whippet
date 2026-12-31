---
title: Console
description: "whippet console: a REPL with the app loaded, its config, storage, logger, database, models and jobs, for one environment, with history."
imports:
  Snippet: ../../../components/Snippet.whip
---

`whippet console` opens a REPL with your app loaded: the runtime config, storage, the logger, the database of `app/db.ts`, every model of `app/models` and every job of `app/jobs`, ready to query, inspect and queue work by hand:

::Snippet(file="framework/console.sh")

## How it works

The console sets `NODE_ENV` to the environment (`--env`, else `NODE_ENV`, else `development`), loads `whippet.config.ts` with its layers and modules, and creates the same storage, runtime config, logger, mailer and job queue the server would. It does not start a server, workers or scheduled tasks.

These names are in scope:

| Name | Value |
| --- | --- |
| `config` | The runtime config, as `ctx.config` |
| `storage` | The app's storage, as `ctx.storage` |
| `log` | The app's logger |
| `db` | The default export of `app/db.ts`, when there is one |
| `models` | Every model exported from `app/models/*.ts`; each is also in scope by its own name |
| `jobs` | The jobs of `app/jobs`, by file name in camel case (`welcome-email.ts` is `jobs.welcomeEmail`) |
| `enqueue`, `emit`, `runTask` | Queue a job, emit an event, run a task now |
| `whippet` | The whole config object |

`await` works at the prompt. Lines are kept in `.whippet/console_history`, so the arrow keys bring back earlier sessions. `.exit` or Ctrl+D closes storage and the database before the process ends.

## Options

| Option | Meaning |
| --- | --- |
| `--env <name>` | The environment, such as `development`, `staging` or `production`. |
| `--force` | Needed with `production`. |
| `--root <dir>` | The project folder. Default: the current folder. |

## Security

Everything typed runs with the app's own access to its data. The console refuses `production` unless `--force` is given, so it cannot be opened there by habit. The history file may hold values you typed; `.whippet/` is ignored by git in the starters.

## Limits

- A queued job runs when a worker picks it up (`whippet jobs work`); with the in-memory queue, nothing outside the console sees it.
- The console imports `app/models` and `app/jobs` files directly; other folders are imported as you use them, with `await import("./app/...")`.

