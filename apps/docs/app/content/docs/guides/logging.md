---
title: Logging
description: "log and ctx.log: levels, channels (console, file with rotation, custom), request ids shared with error pages, and redaction of secrets."
imports:
  Snippet: ../../../components/Snippet.whip
---

`log` from `whippet-lang/log` and `ctx.log` in requests write records with a level, a message and fields to the channels of the `logging` option. Secrets in fields are replaced before any channel sees them, and every record of a request carries its id:

::Snippet(file="framework/config-logging.ts")

::Snippet(file="framework/log-usage.ts")

## How it works

A record has a time, a level (`debug`, `info`, `warn`, `error`), a message, a request id when there is one, and fields. `log.info(message, fields)` writes to the default channels; `log.channel("audit")` writes to the channels you name; `log.child({ job: "import" })` adds fields to every record.

`ctx.log` is `log` with the request's id. A server error is logged under the same id that the error page and the JSON error show, so a visitor's "error id" finds every record of that request.

Channels:

- `console`: readable lines in development (time, level, message, `key=value` pairs, the stack of an `error` field) and one JSON object per line in production. `debug` and `info` go to stdout, `warn` and `error` to stderr.
- `file`: JSON lines appended to a file. When the next line would pass `maxSize`, `app.log` becomes `app.log.1`, the older files move up, and the oldest beyond `maxFiles` is deleted. Writes are synchronous, so lines are never interleaved.
- `custom`: your `write(record)` function, for a log service. A channel that throws is reported on the console; the others still write.

Without the option, there is one console channel. Errors the framework catches (server errors, failed tasks, real-time subscribers, background cache refreshes) go through the same logger.

With [`telemetry`](/guides/observability#logs) exporting over OTLP, every record from the `logging` level up also goes to the collector as an OpenTelemetry log record, in the trace of the request that logged it, whichever channels it was written to.

## Options

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `level` | `"debug" \| "info" \| "warn" \| "error"` | `"debug"`, `"info"` in production | Minimum level of channels without their own. |
| `channels` | object | `{ console: { driver: "console" } }` | Channels by name. |
| `default` | string[] | every channel | The channels of `log.info(...)`. |
| `redact` | string[] | `[]` | More field names to hide. |

Channel fields: `driver` (`"console"`, `"file"` or `"custom"`) and `level`; for the console `format` (`"pretty"` or `"json"`); for a file `path` (relative to the project), `maxSize` (bytes or `"10mb"`, default `"10mb"`) and `maxFiles` (default 5); for custom `write` and an optional `close`.

## Security

Values are replaced by `"[redacted]"` when their field name contains `password`, `secret`, `token`, `authorization`, `cookie`, `apikey`, `privatekey`, `creditcard`, `cardnumber`, `cvv` or `otp` (case, `-` and `_` ignored), at any depth, in `Headers`, `Map` and `URLSearchParams` too. `Bearer` and `Basic` credentials are removed from strings and error messages. Add your own names with `redact`. Errors keep their stack in logs; production responses never show it.

## Limits

- Redaction goes by field name: a secret inside a free-text message is only caught when it is a Bearer or Basic credential.
- Objects deeper than six levels are cut to `"[deep]"`, cycles to `"[circular]"`.
- Each process rotates its own file; give each process its own `path` when several write to one folder.

