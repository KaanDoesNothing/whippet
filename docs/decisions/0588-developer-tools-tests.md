# 0588: How the developer tools are tested

**Status:** accepted, 2026-12-30.

- **Units:** names and route paths, `fill` (repeated lines, leftovers), path checks of module generators, every
  usage error of `make`, `down`/`up` and `console`, conflicts and `--force`, shared setup files, hints, a module's
  generator through the hook, and a config that does not load. Logging: redaction (keys, headers, credentials in
  strings, errors, cycles, depth), levels, channels, children, failing channels, both formats, file rotation and
  every `logging` option error. Maintenance: state, the gate (refresh, JSON, custom page, HEAD, bypass, storage
  failure) and the CLI's state in storage.
- **Plugin:** `ctx.log` and the error page share the request id, with redaction; while down, pages answer 503 with
  `Retry-After` while health and `public/` files answer 200, the secret path's cookie lets a request through,
  `503.whip` is used and `/503` is not a route.
- **Every kind in one project:** the test copies the minimal starter's `tsconfig.json` and layout into a folder
  under `packages/whippet/test/cli/` (inside the package, so `whippet-lang/...` resolves to this package by its own
  name), generates every kind, runs `whippet check` on it (no problems), then runs the generated test together with a
  test of the generated routes (`/about`, `/blog/[slug]`, `/api/health`, `/api/users/[id]`). A kind whose entry
  point is not exported yet is skipped with the reason printed; today none is.
- **The console** runs with in-memory streams: models, jobs, storage, `await` and `NODE_ENV`, history and closing
  the database.

Coverage of the new modules (`src/log`, `src/maintenance`, `src/cli/generate`, `src/cli/console.ts`,
`src/cli/maintenance.ts`): 100% of lines.
