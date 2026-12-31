# 0642: `email.backoff` replaces `email.retryDelay`

**Status:** accepted, 2026-12-31. Settles the `retryDelay` item of [0620](0620-public-api-audit.md) and
follows [0622](0622-durations-sizes-and-option-words.md).

## Decision

`email.retryDelay` was a number of milliseconds, the one duration option that was neither seconds nor a duration
string. It is replaced by `email.backoff`, the same `Backoff` shape jobs use (0570): a duration (`"2s"`, `30`) for
fixed waits, or `{ type, delay, max, factor }`. The default, `{ type: "exponential", delay: "1s", max: "1m",
factor: 4 }`, keeps the old waits of 1, 4 and 16 seconds, now capped at a minute. It applies to direct sends;
queued sends keep their job backoff from `queue.interval`.

Jobs and the mailer share one resolver, `backoffDelays(backoff, where, defaults)` in `jobs/define.ts`, so the
shape, the validation and the messages are the same. `withRetries` takes `delayAfter(attempt)` instead of `delay`
and waits with `setTimeout`, so tests move retries on with `jest.useFakeTimers()` and
`jest.advanceTimersByTimeAsync()` rather than passing a 0 ms delay, which `parseDuration` refuses. Its `sleep`
seam is gone with it.
