# 0418: Cron expressions and the scheduler

**Status:** accepted, 2026-12-30. No new dependency.

`scheduledTasks: { "0 * * * *": ["cleanup"], "@daily": "report" }`. The parser is Whippet's own: five fields (minute,
hour, day of month, month, day of week) with `*`, lists, ranges, `/step` (on `*`, on ranges, or `n/step` meaning from
`n` to the end), month and weekday names, `7` as Sunday, and the macros `@hourly`, `@daily` (`@midnight`), `@weekly`,
`@monthly` and `@yearly` (`@annually`). When both day fields are restricted, a day matches if either does, as in Vixie
cron. Times are the server's local time (containers usually run in UTC). An expression that never matches a date
(`0 0 30 2 *`) and a name that is not a task stop startup.

Bun has `Bun.cron`, but it registers jobs with the operating system instead of calling a function in the server
process, so it does not fit. The scheduler keeps one `setTimeout` per expression, re-armed after each run; waits
longer than `setTimeout` holds are re-armed too. It starts when the server listens and stops with it; graceful
shutdown waits for running tasks within its timeout (0304, 0409).
