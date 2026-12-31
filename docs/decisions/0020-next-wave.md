# 0020: Compound components, streaming, data performance and telemetry follow-ups

**Status:** accepted, 2026-12-31. The user left the choice to Claude ("do what you think is best").

1. **Compound components (language feature).** A component can read the component calls placed inside it, so
   shadcn-style markup works as written: `DropdownMenu` containing `DropdownMenuItem`s, `ToggleGroup` containing
   `ToggleGroupItem`s, `Command` containing `CommandItem`s. Today those take their items as list props (0680).
   Designed and recorded as syntax where it needs any; the shadcn components move to the nested form, keeping the
   list props working. The resize handle gets the right `aria-orientation`.
2. **Streaming HTML and early hints.** Pages send their head and shell at once and stream the rest while slow loads
   finish, with `103 Early Hints` for stylesheets and scripts, and CDN-friendly cache tags (`Surrogate-Key`) with
   purging tied to `invalidate()` and model events.
3. **Data performance.** N+1 query warnings in DevTools with a `with()` suggestion; Postgres connection pooling and
   read replicas (reads to replicas, writes and transactions to the primary).
4. **Telemetry follow-ups.** OTLP protobuf export, the OpenTelemetry logs signal for `ctx.log`, and spans and metrics
   for requests answered before routing (static files, health checks, overload refusals).

Each lands as its own pull request, merged only when CI is green.
