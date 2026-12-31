# 0765: Telemetry follow-ups: tests, overhead and gaps

**Status:** accepted, 2026-12-31. Closes the work of [0760](0760-otlp-protobuf.md) to
[0764](0764-publish-links.md), item 4 of [0020](0020-next-wave.md). No dependency was added.

## Tests

New in `packages/whippet/test/telemetry/`: `protobuf.test.ts` (0760), `logs.test.ts` (the record mapping, the
logger's tap, the `logs`, `protocol` and `compression` options with their environment variables and warnings, and
the runtime exporting gzipped protobuf log records in the current span's trace), `early.test.ts` (spans and metrics
of requests answered before routing; the active-requests counter after a collected, never-finished request, a
finished one, and a reset in between), `publish.test.ts` (the publishing span kept with the message and through a
Redis broker double, forged trace context dropped, the push client handing the event id to its root, and a
`live refresh` span linked to its publish through the action endpoint). `plugin.test.ts` now also checks a
`ctx.log` record exported as an OTLP log record in its request's trace, and `GET static`, `GET prerendered` and
the health check's metric through a real plugin with `public` and `health`.

Line coverage with these tests: `logs.ts`, `otlp-proto.ts`, `config.ts`, `runtime.ts`, `instrument.ts`,
`metrics.ts` and `logger.ts` 100%; `protobuf.ts` 98.3%, `exporter.ts` 99.2%, `http.ts` 99.2%, `otlp.ts` 98.2%. The
telemetry, log, realtime, live, client, server, router, maintenance, blueprints,
engine, devtools, security, extras, assets, integration, jobs, data, forms, session, accounts, helpers, fetch,
site, deploy and CLI suites pass (1,849 tests).

## Overhead

`bun bench/run.ts` on the development machine (Ryzen 7 5800, Windows 11, Bun 1.5.0, other agents using the CPU),
requests per second of `GET /blog`:

| Entry                     | `origin/main` | this branch, run 1 | run 2 |
| ------------------------- | ------------- | ------------------ | ----- |
| identity (no `telemetry`) | 5,202         | 5,107              | 5,144 |
| telemetry off             | 5,576         | 5,356              | 5,059 |
| traced, exported          | 4,967         | 5,223              | 4,994 |
| traced, not sampled       | 5,442         | 5,271              | 5,058 |

Each result is ±6–10%; the branch is within the noise of `origin/main` in every row. Without the option the plugin
registers no arrival hook and each answering hook calls a function that returns its argument. `--check` reports
`http GET /blog (identity)` as about 25% slower than `bench/baseline.json` on both `origin/main` and this branch
in these runs, so the baseline (recorded on a quieter machine) and not this change is behind it; it was not
updated here.

## Gaps

1. gRPC is not implemented (0760); JSON stays the default encoding.
2. Requests answered by the app's own `onRequest` hooks added after Whippet have no span; their active-request
   count is corrected only when the `Request` is collected (0763).
3. A refresh links to its publish only within one process and only to the newest of coalesced publishes (0764).
4. Log records cannot be filtered per channel before export; every record from the level up leaves (0761).
5. `@opentelemetry/api` users still do not join Whippet's traces (0720).
6. The docs site was built; `docs:a11y`, `bun run check` and the end-to-end tests were not run with this change
   (memory limits of the shared machine).
