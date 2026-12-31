# 0579: One queue system: email on jobs, and the DevTools Jobs tab

**Status:** accepted, 2026-12-30. The lead asked for one queue system.

## Email

The email queue of 0546 (`email:queue:*` in storage, its own timer, `email:failed:*`) is replaced by the built-in
job `email:send` on the queue `email`. The email API is unchanged: `queue: true | { interval, maxAttempts }`,
`send(..., { queue: false })`, `flush()` (now `runJobs({ queues: ["email"] })`), and `start()` and `stop()` (now
no-ops: the job workers deliver). The backoff is kept (1, 4, 16 intervals up to six hours, through the new
`factor` of `backoff`), and a failure that will not pass fails the job at once with `JobFailure` and the same log
line. `worker: false` is still accepted and has no effect: which processes deliver is now the `jobs` option's
choice. The two tests that read the storage keys were rewritten against the job queue. The mail channel of
notifications goes through `sendEmail`, so it uses the same queue when one is set.

## DevTools

Under `whippet dev` the app process registers a `jobs` section (0549's mechanism): counts, up to 50 waiting,
running and failed jobs with attempts and last error, the recent events, and two actions, retry and delete (one
failed job or all). The panel's Jobs tab draws it with DOM calls and `textContent`, like the other tabs.
