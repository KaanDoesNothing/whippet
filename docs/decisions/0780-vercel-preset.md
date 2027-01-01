# 0780: `whippet build --preset vercel`

**Status:** accepted, 2026-12-31. Item 4 of [0021](0021-loop-wave-three.md). No new
dependency. Nothing was deployed: the output is checked locally (below).

## Decision

`whippet build --preset vercel` writes Vercel's Build Output API, version 3, to `.vercel/output`:

```text
.vercel/output/
  config.json                 routes, page paths, cron jobs
  static/                     public/ with the prerendered pages, and the hashed files under _whippet/
  functions/__whippet.func/   the whole build, run by Bun: every other request
```

- **One function, built as usual.** The project is built by `runBuild` into `.whippet/vercel` (not `dist/`), with a
  server entry that calls `serveVercel` instead of `serveBuilt`. It creates the same production app, never listens,
  and default-exports `{ fetch }`, the Web handler Vercel's Node.js launcher calls (`index.mjs` re-exports it, and a
  `package.json` with `"type": "module"` sits next to it). The whole build is copied into the function, without the
  `.br`/`.gz`/`.zst` copies: Vercel compresses responses itself (as in 0491). Run directly (`bun server.js`), the
  bundle serves its handler on `PORT`, to try the function locally.
- **Bun runtime.** `.vc-config.json` is `{ runtime: "bun1.4.x", handler: "index.mjs", launcherType: "Nodejs",
shouldAddHelpers: false, supportsResponseStreaming: true }`. Vercel's docs only show `bunVersion` in `vercel.json`;
  the runtime values `bun1.x` and `bun1.4.x` and the Node.js launcher come from `@vercel/build-utils` 15.17.0
  (`BUN_VERSIONS`) and `@vercel/node` 44.0.0, which builds a Bun function as a `NodejsLambda` with that runtime.
  The default is `1.4.x`, the closest to the Bun 1.5 Whippet is developed on; `bunVersion` and `regions` are read
  from the project's `vercel.json` when it has them, and any other value Vercel would refuse stops the build.
- **Routing.** `{ handle: "filesystem" }` first, then `^/(.*)$` to `/__whippet`. Prerendered pages get an
  `overrides` entry (`about/index.html` is served at `/about`, as HTML). Headers for static files go in the `hit`
  phase, which only applies to filesystem hits, so they never replace what the function sends: the app's security
  headers (as the built server adds them to `public/` files; no Content-Security-Policy, see gaps), immutable
  caching for `/_whippet/styles`, `/_whippet/assets` and `/_whippet/client`, and the `headers` of route rules in the
  app's order of specificity, with the i18n prefixes. Validated with `@vercel/routing-utils` 6.6.6 (`routesSchema`
  and `normalizeRoutes`, run from a scratch folder, not added as a dependency).
- **Route rules.** Redirects, CORS, `cache`, `swr`, `isr` and tags keep working inside the function, as on any
  server; only `headers` need a copy for static files. Redirects are not copied into config.json: the built server
  also answers a prerendered page before its rules, so behaviour matches. `cache`/`swr`/`isr` are not turned into
  CDN caching or prerender functions: the page cache skips visitors with cookies, which a CDN keyed by URL cannot do,
  so mapping them would serve one visitor's page to another. The page cache lives in `ctx.storage` at `cache`.
- **Client address.** A function has no socket, and Elysia passes `app.server` to every hook as `server`; the
  handler sets `app.server` to an object whose `requestIP` reads `x-real-ip`, then the first `x-forwarded-for`
  entry. Vercel overwrites both to prevent spoofing (request headers docs). This relies on Elysia reading
  `app.server` per request (checked with Elysia 1.4); rate limits and accounts then see real addresses instead of
  one shared `"unknown"`.
- **Ready at once.** The app's `onStart` never runs without `listen`, so the scheduler, job workers and the email
  start hook do not run, and `/_whippet/health/ready` would say "starting" forever. `WHIPPET_SERVERLESS=1` (set by
  the handler, `src/serverless.ts`) makes the plugin start as ready.
- **Scheduled tasks as Vercel Cron Jobs.** Each `scheduledTasks` expression `n` becomes `GET /_whippet/cron/<n>`
  in config.json `crons`. Vercel takes five numeric fields only, no names or macros, and not both day fields; the
  parsed sets are written back as numbers and ranges, and an expression with both day fields (either matches)
  becomes two jobs. The handler answers only `Authorization: Bearer <CRON_SECRET>` (constant-time; without the
  variable it answers 401 to everyone), and runs each task through the scheduler's own `runScheduled`, extracted
  from `startScheduler` for this second use: the per-run lock dedupes Vercel's occasional double delivery when
  storage is shared. Times are UTC on Vercel, as in most containers.
- **Findings, not refusals.** After the build, each feature that fails or loses data in a function is printed as a
  `whippet build: warning:`, and one that works differently as a `note:`; the build still exits 0, since an app may
  use a feature only in development. Checked from the config (storage mounts on `fs`/`sqlite`, no shared storage,
  `jobs`/`email` and the job folders, `realtime` and its broker, `uploads` without storage, `scheduledTasks`), from
  the files (`socket.ts` routes), from a scan of the app's sources for disk factories (`diskUploads`,
  `defineDatabase`, `sqliteSessionStore`, `sqliteBackend`, `fsDriver`, `sqliteDriver`, except `:memory:`
  databases), and from the bundle (runtime imports of `oxc-parser`, `typescript`, `prettier`, which the function
  cannot load without `node_modules`). That last check was a text search that only warned; [0880](0880-server-bundle-starts-without-node-modules.md)
  replaced it with a build failure that names the package and its import chain.

- **`.vercel/` is generated.** It holds placeholder copies of the templates, so `whippet check`, the auto-import
  scan and the project file lists skip it like `dist/` and `.whippet/`; `.gitignore` and ESLint ignore it too.

## What cannot work in a Vercel function

- **WebSocket routes**: functions do not accept upgrades.
- **Job workers** (and so email, listeners and notifications, which go through the queue, 0579): nothing runs
  between requests. The default SQLite queue cannot even be written. Use a Redis queue and run `whippet jobs work`
  on a server of its own.
- **Anything on the local disk**: SQLite files, `fs` storage, `diskUploads`: the disk is read-only apart from
  `/tmp`, which each instance has to itself. Use Postgres, Redis and `s3Uploads()`.
- **Memory shared across requests**: each instance has its own memory storage, page cache, rate-limit counts and
  realtime broker. Mount Redis or Postgres.
- **Long-lived streams**: server-sent events end at the function's maximum duration (300 s by default); browsers
  reconnect.

## Not chosen

- **`Bun.serve()` in the entry**, as Vercel's Bun page shows: it is detected by Vercel's own build of a source
  project, and `@vercel/backends` wraps it at build time. Prebuilt output is not rebuilt, and the default-export
  `{ fetch }` form is what the Node.js launcher documents for Web handlers.
- **A function per route or prerender functions (ISR)**: one function keeps cold starts and the bundle to one, and
  ISR needs one prerender function per path, which pages with parameters do not have at build time.
- **Generating a job-draining cron**: a per-minute cron fails deployments on Hobby plans (one run a day).
- **Reading `vercel.json` `headers`/`redirects`**: config.json is the whole routing table; keep them in
  `routeRules`.

## Checked, and not checked

- Unit and integration tests (`test/cli/vercel.test.ts`): cron translation, config.json, `.vc-config.json`,
  findings, the handler (method, headers, body, streaming, client address, cron secret, CDN header), and a full
  build of a temp project whose function is imported in a separate process, as the launcher imports it.
- `examples/site` built with the preset; its function imported under Bun 1.5.0 (Windows), and in Docker under
  `oven/bun:1.4` (1.4.5) and `oven/bun:1.3.14` (what `bunVersion: "1.x"` runs) with a read-only root and the
  function mounted read-only at `/var/task`: pages, `HEAD`, 404, a form post with its 303, health, the cron 401,
  and `/status` streaming its first chunk 600 ms before the deferred load. `examples/navigation` with `--prerender`:
  six pages in `static/` with their overrides.
- config.json of both validated with `@vercel/routing-utils` 6.6.6.
- **Not checked**, because nothing was deployed: that Vercel's launcher accepts the default export with
  `runtime: bun1.4.x` in prebuilt output, that the `hit` routes and overrides behave as read, cron delivery, and
  response streaming through Vercel's proxy. Check them on a first deployment.

## Sources

Read on 2026-12-31: vercel.com/docs/build-output-api (configuration, primitives, features),
/docs/functions/runtimes/bun, /docs/functions/runtimes/node-js, /docs/functions/configuring-functions/duration and
/region, /docs/schedules/cron-jobs and /manage-cron-jobs, /docs/caching/cache-control-headers,
/docs/headers/request-headers, /docs/cli/deploy and /docs/cli/build; the npm packages `@vercel/build-utils`
15.17.0, `@vercel/node` 44.0.0, `@vercel/backends` 39.0.0 and `@vercel/routing-utils` 6.6.6.
