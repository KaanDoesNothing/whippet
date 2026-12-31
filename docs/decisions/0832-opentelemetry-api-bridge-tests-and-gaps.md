# 0832: The `@opentelemetry/api` bridge: tests and gaps

**Status:** accepted, 2026-12-31. Closes [0830](0830-opentelemetry-api-bridge.md) and
[0831](0831-opentelemetry-api-mapping.md).

## Tests

All run against the real `@opentelemetry/api` 1.10.0.

- `packages/whippet/test/telemetry/otel-api.test.ts`: the structural types are assigned to the package's
  `TracerProvider`, `ContextManager`, `TextMapPropagator` and `Span` (a compile-time check under `bun run
typecheck`); the option's default and validation; registration of all three globals; a second registration (what
  an SDK registered first looks like) warns and takes nothing over; a missing package, a module that is not the API,
  and a refused registration warn, the last undoing what it registered. Spans: an API span under Whippet's span with
  the library's scope; `getActiveSpan()` stable and the request's span; `startActiveSpan` API, Whippet, API nesting
  with every parent checked and one trace; an explicit context and `context.with` of a stored one; `root: true` and
  a context without a span; attributes (dropped and converted values), events with each time form, links with
  attributes, kind, start and end times, status rules, rename, `isRecording`; `spanContext()` with trace state;
  unsampled parents; suppressed tracing; tracing turned off; tracer reuse and the empty name. `recordException` with
  an `Error` (credentials removed), a string, a code, and nothing to record. Propagation: `inject` with trace state,
  nothing for a root or suppressed context, `extract` with a joined `tracestate` that both API and Whippet spans then
  follow, and an invalid header. The context manager: `bind`, other keys kept while Whippet moves on, `attach` and
  `dispose`, `with` passing `this` and arguments, `enable`/`disable`, and the time and attribute helpers.
- `packages/whippet/test/telemetry/otel-plugin.test.ts`: through the plugin with `otelApi: true` and a fake
  collector, a server route that takes its tracer at module load and calls `startActiveSpan` exports, in the
  incoming request's trace, a `shop-lib` 2.0.0 scope whose `price cart` span descends from the request's server span
  and whose `lookup` client span has an `exception` event. A child process shows that with the option off
  `@opentelemetry/api` is not in the module cache and no global is registered (and both are with it on). Restarting
  telemetry twice in a row (a reloaded plugin) re-registers without a warning, and stopping unregisters.
- `packages/whippet/test/cli/externals.test.ts`: `optionalPeersPlugin` leaves an installed package to Bun, points an
  importer that cannot resolve it at the project's copy, keeps it a bare external when missing, and `Bun.build` of a
  project without the package succeeds.

Line coverage: `otel-bridge.ts`, `otel-register.ts` and `externals.ts` 100%; `runtime.ts`, `tracer.ts` and
`config.ts` (one older line uncovered) keep theirs. The telemetry (193 tests), CLI (419), deploy and build (54),
router, server, live, data, integration and fetch (583), log, jobs, realtime and DevTools suites pass.
`bun bench/run.ts --check` passes: the tracer has no new branch and, with the option off, nothing is imported.
`bun run typecheck`, ESLint and Prettier on the changed files, and `bun run docs:build` pass. `bun run check`,
`docs:a11y` and the end-to-end tests were not run (memory limits of the shared machine).

## Gaps

1. Only traces are bridged. Metrics and logs made through `@opentelemetry/api` (`metrics.getMeter`, the logs API)
   are not recorded; the meter provider stays the API's no-op. Whippet's own `counter`, `histogram` and logs cover an
   app's code.
2. Baggage is neither propagated nor turned into attributes; the composite W3C propagator of the SDK also writes
   `baggage`.
3. `context.bind` binds functions only; event emitters are returned unchanged (the SDK's `AsyncLocalStorage`
   manager patches their listeners).
4. The package's CommonJS and ES module builds keep separate proxy tracer providers. A library loaded with
   `require` that takes its tracer before the bridge registers keeps a no-op tracer; one that takes it later, and
   every library imported as an ES module, is traced. Bun loads `import` of the package as ES modules.
5. Span limits are Whippet's (32 events, 32 links, 2048-character strings); attribute and link counts are not
   limited beyond that, and dropped counts are not reported.
6. Only one registration per process: an app that wants an SDK for some libraries and Whippet for others cannot
   have both.
