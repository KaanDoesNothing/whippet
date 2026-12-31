# 0583: `whippet-lang/log` and the `logging` option

**Status:** accepted, 2026-12-30. Logging channels of item 6 of [0017](0017-full-stack-framework.md).

A new entry point, `whippet-lang/log`, exports `log` (the app's logger), `createLogger`, the channels and the
types; the config gets a `logging` key. Both are added to the conventions' lists.

```ts
logging: {
  level: "info",
  channels: { console: { driver: "console" }, file: { driver: "file", path: "logs/app.log", maxSize: "10mb", maxFiles: 5 } },
  default: ["console", "file"],
  redact: ["ssn"],
}
```

- **Levels** `debug`, `info`, `warn`, `error`; the default minimum is `debug` in development and `info` in
  production, and a channel may set its own.
- **Channels by name.** `console` writes readable lines in development and JSON lines in production (one shared
  `jsonLine` format); `file` appends JSON lines and rotates by size (`app.log` → `app.log.1` ..., oldest beyond
  `maxFiles` deleted), with synchronous appends so lines never interleave and survive a crash; `custom` is a
  `write(record)` function. `log.channel("audit")` picks channels; `default` lists the ones `log.info` uses.
- **Records** are `{ time, level, message, requestId?, fields }`, already redacted and JSON-safe. A channel that
  throws is reported on the console and does not stop the others or the request.
- **Redaction** (on by default, as a security protection): values under field names containing `password`,
  `secret`, `token`, `authorization`, `cookie`, `apikey`, `privatekey`, `creditcard`, `cardnumber`, `cvv` or `otp`
  (ignoring case, `-` and `_`), in nested objects, arrays, `Headers`, `Map` and `URLSearchParams`, and Bearer/Basic
  credentials inside strings. Errors become `{ name, message, stack, cause }`. `redact` adds names.
- `log` is a module-level helper: before the plugin starts (scripts, the CLI) it writes to the console; the plugin
  configures it from `logging` at startup, like `storage()`.

No dependency: the formats and rotation are about 150 lines; pino and winston would bring transports and worker
threads we do not need. Not done: time-based rotation and compression of rotated files (an operator's logrotate does
both), and sampling.
