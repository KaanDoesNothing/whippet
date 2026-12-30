# Milestone 3 plan: framework core

**Build** (decision 0004, revised table): config, file routes, nested layouts, `@route`, `notFound`, `public/`,
`whippet dev`, `whippet build`, `whippet start`, drop-in mounting, sessions and auth helpers (decision 0006).
**Done when:** an existing Elysia app and a fresh project both serve the same pages, with tests.

## Scope

1. **Keys and sessions** (`src/server/keys.ts`, `src/session/`): HKDF-derived keys per purpose (snapshots,
   sessions, CSRF) from `secret` with rotation; the encrypted cookie store (AES-256-GCM, `__Host-` in
   production), `sqliteStore(db)`, `memoryStore()`, custom stores; `ctx.session` with `data`, `set`, `clear`,
   `regenerate`; a typed `Session` interface augmented like `Context`; `identity` defaulting to the session id.
2. **Cross-site protection:** `Origin` and `Sec-Fetch-Site` checks on every non-GET request handled by the plugin
   or using the session (the action endpoint reuses it in milestone 5).
3. **`whippet-lang/auth`:** `requireSession`, `requireRole`, `hashPassword`, `verifyPassword` (dummy hash for
   unknown users), and a `rateLimit` hook.
4. **Config:** `defineConfig()` in `whippet.config.ts`, the same object as the plugin options.
5. **File routes:** `app/pages/**` (`index.whip` → `/`, `[id].whip` → `:id`, `[...rest].whip` → `*`),
   `_layout.whip` nesting through `@children`, `@route` (params and query schemas, `load`, `redirect`,
   `notFound`; only under `pages/`), `404.whip`, `public/` static files, and drop-in mounting with
   `whippet({ pages: "./app/pages" })`.
6. **CLI:** `whippet dev` (watches `.whip` files, error overlay with the code frame, reloads open pages),
   `whippet build` (compiles every page with the `Bun.build` plugin into `dist/`), `whippet start`.
7. **Examples:** `examples/site` as a fresh project and `examples/dropin` as an existing Elysia app mounting the
   same `app/pages`; one test suite runs against both.
8. **Docs:** guides for pages and routing, layouts, sessions and sign-in, configuration; reference for the CLI
   and the new error codes.

## Work split

| Agent         | Owns                                                                | Records   |
| ------------- | ------------------------------------------------------------------- | --------- |
| Sessions      | `src/server/keys.ts`, `src/session/`, `src/auth.ts`, request checks | 0100–0109 |
| Routing       | `@route` in the compiler, `src/router/`, config, examples           | 0110–0119 |
| Dev and build | `whippet dev`, `build`, `start` (`src/cli/`)                        | 0120–0129 |
| Docs          | `apps/docs` pages for this milestone                                | 0130–0139 |
