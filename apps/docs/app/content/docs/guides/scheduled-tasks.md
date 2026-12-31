---
title: Scheduled tasks
description: "app/tasks with defineTask, scheduledTasks with cron expressions, runTask() and whippet task run."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

A task is a piece of work that runs outside a request: clean up old records, send a daily report, warm a cache. Each task is a file in `app/tasks` that default-exports `defineTask` from `whippet-lang/app`. Run it on a schedule, from the command line, or from code.

::Snippet(file="framework/app/tasks/cleanup.ts")

Run it every hour:

::Snippet(file="framework/config-tasks.ts")

## How it works

A task's name is its path in `app/tasks` without `.ts`, with `/` written as `:`: `app/tasks/reports/daily.ts` is `reports:daily`. Files whose name starts with `_` are helpers, not tasks.

`run` receives `payload` (what the caller passed, `{}` from a schedule), `scheduledTime` (for scheduled runs), `storage`, `config` (the [runtime config](/guides/runtime-config)), `log` (the app's logger with `task` on every record) and `name`. It may return a JSON result.

The schedule starts when the server listens and stops with it. When the server shuts down, it waits for running tasks as long as it waits for requests in flight (see [Deploying](/guides/deploying)).

A task runs once at a time in a process. When its next time comes while it is still running, that run is skipped and a line is logged. `runTask(name, { payload })` starts a task from code and throws when it is already running:

::Snippet(file="framework/app/tasks/reports/daily.ts")

From the command line, without starting the server:

::Snippet(file="framework/task-run.sh")

`whippet task run` exits with 0 when the task finished, 1 when it failed and 2 for a usage problem, so it fits a system cron job or a CI step.

## Options

`scheduledTasks` maps cron expressions to task names (one name or a list). An expression has five fields:

| Field        | Values                 | Example                 |
| ------------ | ---------------------- | ----------------------- |
| minute       | 0 to 59                | `*/15`: every 15 minutes |
| hour         | 0 to 23                | `9-17`: 09:00 to 17:59  |
| day of month | 1 to 31                | `1,15`                  |
| month        | 1 to 12 or `jan`-`dec` | `*`                     |
| day of week  | 0 to 7 or `sun`-`sat`  | `mon-fri`; 0 and 7 are Sunday |

`*` is every value, `a-b` a range, `a,b` a list and `/n` a step. When day of month and day of week are both set, a day matches if either does. The macros `@hourly`, `@daily`, `@weekly`, `@monthly` and `@yearly` are short for the common cases. Times are the server's local time; containers usually run in UTC.

A name that is not a task, or an expression that cannot run (`0 0 30 2 *`, February 30th), stops the server at startup with a message naming it.

## Limits

- The schedule runs in every server process, and each scheduled time runs once: the first process to take its lock in [storage](/guides/storage#locks) runs it. That needs storage shared by the processes (SQLite on one machine, Redis or Postgres across machines). With memory storage, only the first worker of `whippet start --workers` runs the schedule; separate servers with memory storage each run it.
- A run still going in another process makes the next time skip, with a line in the log.
- Tests and the prerender pass of `whippet build` never start the schedule: only a listening server does.
- A task that never finishes holds shutdown until the timeout, then the process exits anyway.
