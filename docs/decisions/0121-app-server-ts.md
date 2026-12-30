# 0121: What `app/server.ts` exports

**Status:** accepted, 2026-12-30. Settles "server.ts optional: extra Elysia routes, plugins, hooks" from
[0004](0004-full-framework-scope.md).

A project run by `whippet dev` and `whippet start` has no `server.ts` of its own to write `new Elysia()` in. When it
needs API routes, an Elysia plugin or a hook, it adds `app/server.ts`, whose **default export** is either:

1. **an Elysia instance**, mounted with `app.use(instance)`:

   ```ts
   import { Elysia } from "elysia";
   export default new Elysia().get("/api/health", () => ({ ok: true }));
   ```

2. **a function** that receives the app (already carrying the Whippet plugin, so `session`, `whippet` and `render`
   are there) and returns it:

   ```ts
   import type { AnyElysia } from "elysia";
   export default (app: AnyElysia) => app.onRequest(({ request }) => console.log(request.url)).get("/api/x", () => 1);
   ```

The instance form is the idiomatic Elysia plugin and keeps its own types. The function form exists because Elysia
applies most hooks only to routes registered after them, and some setups (a global `onError`, `decorate`,
`listen` options) need the app itself. Anything else as the default export, or a function that returns something
other than an Elysia app, stops startup with a message that shows the expected shape.

The file is applied after the framework core has created the app (`createApp`), by `buildApp` in
`src/cli/framework.ts`, the same code for `whippet dev` and the production bundle. Its routes therefore sit next
to the file routes; Elysia's router prefers static segments over parameters over catch-alls, so `/api/health`
wins over `pages/[...rest].whip` whatever the order.

**Not chosen:** a named export (`export const server = ...`) or a config field (`server: "./app/server.ts"`). The
fixed path matches the rest of the layout (`app/pages`, `public`), and a default export leaves the file free to
export helpers for tests.

**Existing Elysia apps** do not use this file: they already own their `server.ts` and mount Whippet with
`app.use(whippet(config))`.
