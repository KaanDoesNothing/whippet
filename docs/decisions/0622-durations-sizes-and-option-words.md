# 0622: One word and one format per kind of option

**Status:** accepted, 2026-12-31. Part of [0620](0620-public-api-audit.md).

## Decision

Options that mean the same thing use the same word and the same format, in every feature.

| Meaning                        | Word                                                     | Format                        | Where                                                                                                  |
| ------------------------------ | -------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------ |
| How long something stays valid | `maxAge`                                                 | seconds or a `DurationString` | `session`, `cached()`, route rules' `cache` and `cors`, `accounts.apiTokens`, `storage.set()`          |
| How long to wait for one try   | `timeout`                                                | seconds or a `DurationString` | `defineJob`, queued listeners and notifications, `smtpTransport`, `httpTransport`, `providerTransport` |
| How many tries after the first | `retries`                                                | a whole number                | `defineJob`, queued listeners and notifications, `email.retries`, `email.queue.retries`                |
| Largest request body           | `maxBody`                                                | bytes or a `SizeString`       | `http`, `defineRoute`, `live`                                                                          |
| Largest file or message        | `maxFileSize`, `maxRequestSize`, `maxSize`, `maxMessage` | bytes or a `SizeString`       | `uploads`, `upload()`, `email`, `logging` file channels, `realtime`, `defineSocket`                    |

`DurationString` (`"30s"`, `"15m"`, `"8h"`, `"7d"`, `"2w"`) and `SizeString` (`"512kb"`, `"8mb"`, `"1gb"`) are
exported from `whippet-lang/config`, next to `defineConfig`. One parser each reads them (`session/duration.ts` and
`server/size.ts`), and both throw `whippet: <key>: <value> is not a duration. Use ...` (or `a size`), the startup
error format of the conventions.

## Changes

- `storage.set(key, value, { maxAge })`; was `{ ttl }`. The session store on storage and `cached()` pass `maxAge`.
- `smtpTransport({ timeout })`, `httpTransport({ timeout })` and `providerTransport(name, { timeout })` take seconds
  or a duration string; they took milliseconds. The default stays 30 seconds. Timeout messages say "within 30 s".
- `email.queue.retries` (default 7); was `email.queue.maxAttempts` (default 8). The same eight tries in all.
- `live.maxBody` accepts a size string, such as `"64kb"`; it took a number only. It must still be at least 1 KB.
- `logging` file channels' `maxSize` is typed `number | SizeString`; it was `number | string`.
- Option labels in messages are config paths: `session.maxAge`, `live.expiry`, `live.maxBody`, `jobs.pollInterval`,
  `routeRules["/blog/**"].cache.maxAge`; some were written as `whippet({ session: { maxAge } })` and some carried
  their own `whippet: ` prefix, which printed it twice.
- `DurationString` is no longer exported from `whippet-lang/session`.

## Not changed

- `email.retryDelay` stays in milliseconds for now; see the open items of 0620.
- `maxFileSize` and `maxRequestSize` of `uploads` keep their names: an upload request holds several files, and both
  limits exist. `upload({ maxSize })` is the per-field override of `maxFileSize`.
- `JobContext.maxAttempts` (a number the worker reports, not an option) keeps its name.
