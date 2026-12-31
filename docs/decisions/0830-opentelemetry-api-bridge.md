# 0830: An opt-in bridge for `@opentelemetry/api`

**Status:** accepted, 2026-12-31. Item 2 of [0023](0023-loop-wave-five.md); closes gap 5 of
[0765](0765-telemetry-follow-ups-tests-and-gaps.md). Mapping in [0831](0831-opentelemetry-api-mapping.md), tests and
gaps in [0832](0832-opentelemetry-api-bridge-tests-and-gaps.md).

## Decision

`telemetry.otelApi: true` registers Whippet as the global tracer provider, context manager and propagator of
`@opentelemetry/api`, so spans made through the API (libraries, instrumentations, an app's own code) are Whippet
spans in the current request's trace. Whippet stays without an SDK (0720).

- **Opt-in by config, not by detection.** The option is a boolean under `telemetry`, off by default, like every
  feature that is not a security protection (conventions). Turning the bridge on whenever the package resolves was
  rejected: `@opentelemetry/api` often arrives as a transitive dependency (ORMs, HTTP clients), so an app would
  change behavior on an unrelated install, and an app that runs an SDK of its own would get warnings it did not ask
  for. The name follows the conventions' camelCase nouns and the package's short name; it is read only when the
  rest of `telemetry` is on, and `true`/`false` is checked at startup in the usual error format.
- **Registration through the package's own setters.** `src/telemetry/otel-register.ts` imports the app's copy of
  the package and calls `context.setGlobalContextManager`, `trace.setGlobalTracerProvider` and
  `propagation.setGlobalPropagator`. Writing to `globalThis[Symbol.for("opentelemetry.js.api.1")]` directly was
  rejected: the setters also refuse to register over a global object made by another version of the package, and
  `setGlobalTracerProvider` gives the proxy tracers that libraries took at load time their delegate.
- **Never a takeover.** Before registering, the bridge reads the global object behind
  `Symbol.for("opentelemetry.js.api.1")`; when any of `trace`, `context` or `propagation` is set (an SDK such as
  `NodeSDK` started first), it registers nothing and warns once at startup. A missing package, a module that is not
  the 1.x API, and a refused registration (another version made the globals first) also warn and register nothing;
  a partial registration is undone. Stopping telemetry unregisters exactly what was registered, and a setup started
  right after (a reloaded plugin) waits for that first. The bridge objects are made once per copy of the API and
  registered again on a restart, because a library keeps the tracer it was handed the first time.
- **Asynchronous, and harmless that way.** The import is dynamic, so the bridge is in place a moment after the
  plugin starts, before the server answers. A library that takes a tracer earlier gets the API's proxy tracer,
  which follows the provider once registered; the plugin test's server route takes its tracer when its module
  loads.
  `flushTelemetry()` waits for the registration.

## `@opentelemetry/api` as an optional peer dependency

`whippet-lang` lists `@opentelemetry/api` `^1.9.0` as an optional peer. 1.9 is the first version whose `Span` has
`addLink`, which the bridge implements; an app should install the newest 1.x, because the global registered from an
older copy refuses libraries built against a newer minor. Version 1.10.0 (Apache-2.0, no dependencies, published
2026-10-20) is the current release.

No source file names the package in a type: the parts the bridge implements are written out as structural types
(`otel-types.ts`), and the import is `import("@opentelemetry/api" as string)`. TypeScript resolves no module for an
import whose specifier is not a plain string literal, so an app without the package still type-checks the
`whippet-lang` sources it imports; Bun's parser drops the `as` and sees the literal, so a build bundles the app's
copy once and the app, its libraries and the bridge share one module and one proxy tracer provider. A variable
specifier (as for Prettier, 0073) was rejected for that reason: the bundled app would keep its own copy of the
package while the bridge loaded a second one from `node_modules`, and tracers taken at load time would stay no-ops.

When a project does not have the package, `Bun.build` cannot resolve the literal. `optionalPeersPlugin` in
`src/cli/externals.ts` (used by `whippet build` and `whippet build --compile`) leaves it to Bun when the importer
resolves it, points it at the project's copy when only the project does (isolated installs), and keeps a bare
external import otherwise; that import only runs with the option on, which then warns that the package is missing.

With the option off the package is never imported, and nothing on the hot path changes: the tracer has no new
branch, and `startTelemetry` skips the registration entirely.

## `@opentelemetry/api` as a development dependency

The repository root has `@opentelemetry/api` `1.10.0` (exact) in `devDependencies`, for the tests that run the
bridge against the real package, the compile-time check that the structural types match its interfaces, and the
docs sample. It adds one package with no dependencies to the install.
