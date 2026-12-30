# 0110: The `@route` section

**Status:** accepted, 2026-12-30. Implements decision 1 of [0004](0004-full-framework-scope.md); replaces the
WHIP9001 reservation.

## Syntax

As 0004 shows, between `@props` and `@server`:

```pug
@route
  params: t.Object({ id: t.Integer() })
  query: t.Object({ tab: t.Optional(t.String()) })
  load user = findUser(params.id) ?? notFound()
```

- `params:` and `query:` take a `t` schema and may each appear once, anywhere in the section; a second one is
  WHIP2008. Without one, `params` and `query` are still in scope, as the strings Elysia passes
  (`Readonly<Record<string, string>>`, `Readonly<Record<string, string | undefined>>`).
- `load name = expression` lines run in source order, each awaited, each seeing the ones before it, as in `@server`.
  A load may not reuse the name of a prop, `params`, `query` or another load (WHIP2008).
- Built-ins: `ctx` (the resolved context, with `ctx.session`), `t`, and `redirect(url)` and `notFound()`, which
  **throw** (type `never`), so `?? notFound()` reads naturally. `throw redirect(...)` with the imported function
  still works, because the built-in throws first.
- **WHIP3005:** `@route` is only allowed in a file whose path has a `pages` directory segment (`isPageFile`).
  The check runs in analysis with the file name the loader or `whippet check` passes.

## Compiled shape

The module gains a named export next to the default component (decision 0003 is otherwise unchanged):

```ts
const $route = $w.route({
  schemas: (t) => ({ params: t.Object({ id: t.Integer() }), query: null }),
  async load({ params, query, ctx, t, redirect, notFound }) {
    const user = await (findUser(params.id) ?? notFound());
    return { params, query, user };
  },
});
export { $route as route };
```

`render` starts with `const { params, query, user } = $w.routeData<...>($ctx, id)`. The router passes the load's
result as `RenderOptions.route` (a new optional field of `RenderContext`, never passed to nested components).
Rendering such a component without it, for example through `render()` in a hand-written route, throws a
`TypeError` that says to mount the pages directory. `t` is an argument of `schemas`, so the runtime never imports
Elysia; `$route` keeps an import named `route` from clashing.

## Validation and status codes

The router validates with Elysia's `getSchemaValidator(schema, { coerce: true, additionalProperties: true })`
(so `"42"` becomes `42` for `t.Integer()`) and applies schema defaults first (`applySchemaDefaults`).

- **Invalid `params` → 404**, rendered with the nearest `404.whip`. The URL names no existing page: `/users/abc`
  is as missing as `/users/999`.
- **Invalid `query` → 400** with a small built-in page. The page exists; the request is malformed.
- Extra properties are allowed in both, so a layout's schema can describe only what it uses and tracking
  parameters (`?utm_source=`) never break a page.

## Shadow TypeScript

`@route` becomes a module-level `async function $$routeLoad()` that destructures `ctx`, `t`, `redirect` and
`notFound` from a declared `$$route()`, types `params` and `query` as `Static<typeof schema>`, and returns the
names; `$$render` then destructures them. Keeping it in its own function keeps its built-ins apart from those of
`@server` (both have `ctx`, `t`, `redirect`). The ESLint virtual module declares `params` and `query` as
constants initialised with their schema (implicit names without one) and adds `notFound` to the implicit names.
The formatter prints `params`, `query`, then the loads.

## Not done

- ~~Typing `ctx` as `ResolvedContext` in `@server` (0103 asks for it) is left to the live-components milestone.~~ Done in
  milestone 3, see [0131](0131-server-ctx-resolved-context.md).
- `whippet check` does not know that pages are rendered without props; a required prop in a page goes unreported.
