# 0030: Shape and typing of the Elysia plugin

**Status:** accepted, 2026-12-30

## Context and `render` are resolved per request

`whippet(options)` returns an Elysia instance with one `resolve` and one `onError`, both `{ as: "global" }`, so
they reach every route of the app that uses the plugin, including routes inside `.group()`.

The resolver awaits `options.context(request)` and returns `{ whippet, render }`. `render` is created per request
(not `decorate`d once) because it must hand the resolved context to components (`$ctx.context`). The cost is
one closure per request. `context` runs for every route, including static ones such as `/admin.css`; making it
lazy would turn `whippet` into a promise in routes, which is worse.

`context` receives `RequestContext`, a `Pick` of Elysia's `Context` (`request`, `cookie`, `headers`, `set`,
`server`, `path`). Elysia's own `Context` type is invariant in its route parameters, so a route-specific context is
not assignable to the general one; the `Pick` is.

## `context` and `identity` are required only when `Context` has fields

`WhippetOptions = BaseOptions & ({} extends Context ? Partial<ContextOptions> : ContextOptions)`. An app that
augments `Context` with a required field (the admin's `user`) must provide both, so it cannot forget to bind
snapshots to a user. A tool that only renders (the docs site) can pass just `secret`. The defaults are an empty
context and no identity.

## `render` typing

`.whip` imports are `Component<UnknownProps>` (an open record) until `whippet check` in milestone 2. `render` is
an overloaded interface: `render(Component<P>, NoInfer<P>, { status })` and
`render(Component<P>, NoInfer<P>, { status, layout: Component<L>, layoutProps: NoInfer<L> })`. `NoInfer` makes the
component decide the props type, so wrong props are reported on the props, not on the component. `layout`
without `layoutProps` is a type error. The page renders before the layout, and reaches it as `$ctx.children`.

## Component contract used by the plugin (for codegen)

`Component<Props>` in `whippet-lang` is `{ name, id, render(props, $ctx): Promise<string> }`, and `$ctx` is
`RenderContext { children?: Slot; slots: Record<string, Slot>; context: Context }` with
`Slot = () => Promise<string>`. Slots are functions so content that is never output is never rendered.
`$w.component()` in the runtime should return this shape.

## Redirects

`redirect(url)` from `whippet-lang` returns a `Redirect` (an `Error` subclass, so `throw redirect()` passes
`only-throw-error`). It is recognised by a `Symbol.for` brand, not `instanceof`, so duplicate package copies
still work. The plugin's `onError` turns it into `303 See Other` with `Location`, whether it was thrown by
`context`, a route or a component. `redirect` accepts paths (`/x`, `./x`, `../x`, `?q`, `#f`) and absolute
`http(s)` URLs only; protocol-relative `//host`, `javascript:` and control characters throw a `TypeError`.

## Production errors

With `production` (default `NODE_ENV === "production"`), errors with Elysia code `UNKNOWN` or
`INTERNAL_SERVER_ERROR` return a generic HTML 500 page with a random error id; the error and id go to `log`
(default `console.error`). Validation, parse and not-found errors keep Elysia's responses. In development the
plugin leaves errors to Elysia.

## Secrets

Every key (a string, or each entry of an array for rotation) must be a string of at least 32 UTF-8 bytes, and the
array must not be empty. Violations throw when `whippet()` is called, so the server does not start.
