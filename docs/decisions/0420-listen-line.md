# 0420: `listen` in `@server` subscribes a live component to topics

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). **New syntax**, raised as such. Implements item 2 of
[0013](0013-nuxt-parity-scope.md) together with 0421 to 0429.

## The line

```whip
@server
  guard requireUser(ctx)
  listen "orders"
  listen `orders:${ctx.user!.id}`
```

`listen expr` takes one expression: a topic (a string) or a list of topics. Several `listen` lines add up. The
expression is evaluated by the server **after the guard of every render** (first render, actions, refreshes) and
may use props, `ctx` and imports, but not state or loads (WHIP3013 with its own reason, like a guard), so a topic
never depends on anything the browser sent. A component without the line compiles exactly as before; one with it
gets a `topics(env)` part in its `LiveDefinition` (an optional field; 0170 is otherwise unchanged).

## Why a new line rather than no syntax

The least syntax would have been a function called in an existing line, such as `guard listen("orders")`. It was
rejected: it reads as a guard, and the `require-guard` ESLint rule would count it as one, so a component could look
protected when it is not. A `load` line runs after the action and can read state, so the browser could steer which
topics it hears. A section line is in the family conventions.md allows (`@server` lines), reads as what it does,
and lets the checker give precise errors. `listen` was chosen over `subscribe` because the verb on the other side
is `publish`, and `subscribe` is the method name on sockets (0426).

## Tooling updated

Parser (`WHIP2008` for a missing topic; the unknown-keyword suggestion lists `listen`), checker (rules as above),
codegen, shadow TypeScript (`$$listen(topics: string | readonly string[])`, so `listen 42` is a type error),
formatter, ESLint parser (a `WhipListen` node, not a guard), VS Code grammar and completion, the `@server` reference
page.
