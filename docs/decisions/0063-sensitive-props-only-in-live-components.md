# 0063: `no-sensitive-state` reports props only in live components

**Status:** accepted, 2026-12-30. It narrows the brief's wording ("state or props"); accepted by the lead under decision 0008, and listed in the final report so the user can revisit it.

## Context

The brief's rule table says `no-sensitive-state` reports "State or props named like a password, token or
secret". The reason for the rule is that snapshots are signed, not encrypted: whatever is in them is readable in
the browser. A snapshot holds the props and state of a **live** component.

The props of a component without `@server` are only used while rendering on the server and never reach the
browser. `@props` with `apiKey: string` in a static layout that builds a server-side URL is safe.

## Decision

- `state` in `@server` and `@client` is always checked (client state is sent to the browser as JSON).
- Props are checked only when the file has `@server`.

## Consequences

Fewer false positives in static components. If a static component later becomes live, the rule starts
reporting its sensitive props, which is the moment they start leaking. If the lead prefers the literal reading
(every prop, everywhere), the change is one line in `src/rules/no-sensitive-state.ts` and one test.
