# 0103: The resolved context carries the session; identity defaults to the session id

**Status:** accepted, 2026-12-30. Refines [0030](0030-elysia-plugin-api.md).

## Resolved context

`whippet` in routes (and `$ctx.context` in components) is now a **copy** of what `context` returns, with `session`
added as a **non-enumerable** property. Its type is `ResolvedContext = Context & { readonly session: SessionHandle }`,
exported from `whippet-lang`.

- A copy, because `context` may return a shared object, and attaching one request's session to it would leak that
  session to other requests. The copy keeps the prototype and the property descriptors (getters stay getters).
  Class instances with `#private` fields do not survive copying, so `context` should return a plain object.
- Non-enumerable, so spreading the context into props or serialising it never copies the session.
- `session` is reserved: a `context` that returns its own `session` field fails with a clear error.

This changes one milestone 1 test ("passes the resolved context to components and routes"): the context is no
longer the same object, but has the same fields. The test was updated.

**For the compiler:** `ctx` in `@server` should be typed `ResolvedContext` rather than `Context`, so `ctx.session`
type-checks in guards and `@route`.

## Identity

`identity` now receives `ResolvedContext`. When `session` is set, `identity` is optional even if `Context` has
required fields (`WhippetOptions` gains a `SessionContextOptions` branch), and defaults to `sessionIdentity`:
`ctx.session.id ?? "guest"`. The session id is public by design (0101), so it is safe in a readable snapshot; the
cookie value never would be. `identityFor(option, sessionsOn)` in `src/session/identity.ts` picks the function.
Snapshots (live components) will call it; nothing reads identity yet, so the plugin does not call it today.
