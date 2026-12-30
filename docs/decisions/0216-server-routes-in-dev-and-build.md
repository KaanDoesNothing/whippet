# 0216: Server routes and middleware in `whippet dev` and `whippet build`

**Status:** accepted, 2026-12-30. Applies [0120](0120-dev-server-process-model.md) and
[0122](0122-build-output-and-start.md) to [0210](0210-server-routes.md) and [0212](0212-middleware.md).

## Decision

- **Loading.** Route and middleware modules are imported on their first request and kept for the process, like
  pages (0111). A failed import is retried on the next request.
- **Development.** `whippet dev` already watches `.ts` files and restarts the app process on a change (0120), so
  editing a route or a middleware reloads it with no new code. An error in a route module shows up on its first
  request, as a JSON 500 with the message, not in the overlay: the overlay compiles `.whip` and `.md` files up front
  because only they have compile errors of their own; a `.ts` syntax error is Bun's and reaches the response.
- **Build.** `bundledFiles` adds every server route and `_middleware.ts` under `app/api`, the global middleware in
  `app/middleware` and every `_middleware.ts` under `app/pages` (`routeModuleFiles`). They are imported statically
  by the generated entry, so `Bun.build` compiles them, and get placeholders at their paths (a stub that throws), so
  the scans find the same files in `dist/` and `serveBuilt` answers their imports from the bundle. No build-only
  code path in the router.
- Only the default directories are bundled. A config that names other `api` or `middleware` directories works in
  development and with an existing app, but not with `whippet build`, the same limit `pages` has.
- When prerendering, the build also writes `sitemap.xml` ([0215](0215-sitemap.md)).
