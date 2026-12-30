# 0130: A typed `app/server.ts`: `WhippetApp` and `defineServer`

**Status:** accepted, 2026-12-30. Refines [0121](0121-app-server-ts.md).

## The problem

A fresh project handles a sign-in `POST` in `app/server.ts`. With the function form of 0121,
`(app: AnyElysia) => app.post("/login", ...)`, the handler's `session` is `any`: the session, the resolved context
and `render` were not typed there, so the one place a fresh project writes `session.set()` had no type check.
The instance form (`new Elysia().post(...)`) cannot see the plugin's `resolve` at all.

## Decision

`whippet-lang/app` exports two things:

- `type WhippetApp = ReturnType<typeof whippet>`: the plugin instance's type, which carries the plugin's global
  `resolve` (`whippet`, `session`, `render`) in its generics.
- `defineServer(extend)`, which returns `extend` unchanged and types its parameter as `WhippetApp`:

  ```ts
  // app/server.ts
  import { defineServer } from "whippet-lang/app";

  export default defineServer((app) =>
    app.post("/logout", async ({ session, redirect }) => {
      await session.clear(); // typed: SessionHandle
      return redirect("/", 303);
    }),
  );
  ```

  It is generic over the whole function (`Extend extends (app: WhippetApp) => AnyElysia | Promise<AnyElysia>`), so
  a synchronous function stays synchronous in its type and can be applied directly by an existing app.

Nothing changes at runtime: `applyServer` still calls the default export with the app (`createApp` returns
`new Elysia().use(plugin)`). The instance form stays valid for routes that need no session.

`createApp` now returns `Promise<WhippetApp>` instead of `Promise<AnyElysia>` (0114 chose `AnyElysia` because a
bare `Elysia` type cannot hold the plugin's context; `WhippetApp` can). Code that calls `createApp` itself, such as
a test, can then apply `app/server.ts` with full types.

## Sharing it with an existing app

`new Elysia().use(whippet(config))` is assignable to `WhippetApp` (checked with TypeScript 6.0 and Elysia 1.4.34).
After other routes are added it no longer is: Elysia's route table is a type parameter used in both directions,
so the types are invariant in it. An existing app therefore applies such a function **right after**
`.use(whippet(...))`, before its own routes. `examples/dropin` does exactly that with the site's `app/server.ts`:

```ts
export const app = signIn(new Elysia().use(whippet({ ...config, pages: "../site/app/pages" }))).get("/api/users", ...);
```

## Not chosen

- **A type-only plugin** (`new Elysia({ name }).use(whippetTypes)` whose type claims the resolve): it would let
  the instance form see `session`, but its type would lie outside a Whippet app, where `session` is `undefined`.
- **Calling `whippet()` again in `app/server.ts`**: a second plugin would add a second cross-site check, session
  resolve and error handler, with options of its own that could disagree with the config.
- **Typing `ServerExtension` itself with `WhippetApp`** and no helper: an exported arrow function still needs its
  parameter annotated; `defineServer` gives it contextually, as `defineConfig` does for the config.
