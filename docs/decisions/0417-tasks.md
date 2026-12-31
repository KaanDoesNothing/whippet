# 0417: Tasks

**Status:** accepted, 2026-12-30.

A task is `app/tasks/<path>.ts` with `export default defineTask({ meta?, run })`. Its name is the path without the
extension, with `/` written as `:` (`app/tasks/db/cleanup.ts` is `db:cleanup`). Files starting with `_` and files
with more than one dot (tests, declarations) are not tasks. Tasks are found at startup and imported when they first
run; `whippet build` bundles them like server routes (0216).

`run` receives `{ name, payload, scheduledTime?, storage, config }` and may return a JSON result. A task runs at most
once at a time per process: `runTask(name)` from `whippet-lang/app` throws `already running`, and the scheduler skips
the tick with a log line. Nothing is locked across processes; the guide says to run the schedule in one process when
that matters.

`whippet task run <name> [--payload <json>] [--root <dir>]` runs a task without starting the server: it loads the
config, opens storage and runtime config as the server would, prints the result as JSON and exits 0, 1 when the task
failed, or 2 for a usage error. `whippet task list` prints the names.

**Update (0704):** scheduled runs are now locked across processes through the app's storage; see [0704](0704-scheduled-tasks-across-processes.md).
