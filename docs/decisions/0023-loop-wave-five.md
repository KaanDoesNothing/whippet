# 0023: Request cancellation, an OpenTelemetry API bridge and a documentation audit

**Status:** accepted, 2026-12-31. The improvement loop continues, from gaps recorded in 0765 and 0809 and from the
pace of recent changes.

1. **Request cancellation:** when a visitor leaves before a page finishes, deferred loads keep running and their
   results are dropped (0809). A request gets a cancellation signal that ends when the client disconnects or the
   response is complete; loads, `fetch` lines, outgoing requests and long queries can use it, and deferred loads stop
   when nobody is waiting.
2. **OpenTelemetry API bridge:** code that uses `@opentelemetry/api` (libraries, SDK instrumentations) joins
   Whippet's traces instead of starting its own (0765), without making the API a dependency of apps that don't use
   it.
3. **Documentation audit:** every public export, CLI command and flag, config key and error code is documented, the
   guides cover the features added since milestone 9 (streaming, compound components, Vercel, `whippet bench`,
   safer defaults), samples compile, and naming follows `docs/conventions.md`.

Each lands as its own pull request, merged when CI is green. Nothing is deployed.
