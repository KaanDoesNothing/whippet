# 0131: `ctx` in `@server` is the resolved context

**Status:** accepted, 2026-12-30. Does what [0103](0103-resolved-context-and-identity.md) asks of the compiler and
closes the gap noted in [0110](0110-route-section.md).

The shadow TypeScript (decision 0050) declared `ctx` in `@server` as the application's `Context`, while `@route`
already used `ResolvedContext` (`Context & { readonly session: SessionHandle }`). Components receive the resolved
context at runtime (0103), so `ctx.session` in a guard was correct code that `whippet check` rejected.

Now both preludes use `ResolvedContext`, imported once in the shared prelude as `$$ResolvedContext` (the
`Context` import was only used by `@server`, so it is gone). `ctx.session.id`, `ctx.session.data` and
`requireSession(ctx)` type-check in `@server`; a misspelt member is still TS2339 (a test in
`test/check/scope.test.ts`). The `@route` and `@server` scopes stay separate functions, as 0110 describes.

The ESLint virtual module only lists `ctx` as an implicit name and needs no change.
