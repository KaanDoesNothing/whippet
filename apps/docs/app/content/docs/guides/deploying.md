---
title: Deploying
description: whippet build and start, workers, one executable, a static site, Docker, Vercel, health checks and graceful shutdown.
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

::Callout(title="An experiment" tone="warning")
  Whippet is not ready for production and is not published. This page describes what `whippet build` and `whippet start` do, so you can try a build; it is not advice to run Whippet on a real site.

A Whippet project is deployed as one bundle: `whippet build` compiles every template, the config and `app/server.ts` ahead of time, so the server never compiles anything and a template error fails the build instead of a request.

::Snippet(file="framework/deploy.sh")

## How it works

### What whippet build writes

::Snippet(file="framework/dist.txt")

- Everything is written to a staging folder first and replaces `dist/` only when the build succeeds, so a failed build never replaces a working one.
- A template with errors fails the build: each error is printed with its code frame, and the command exits with status 1.
- The placeholders keep the project's layout, so the server finds pages exactly as in development, and the code for each one comes from the bundle. A placeholder `.ts` file throws if anything runs it.
- The compiler, TypeScript and Prettier are left out of the bundle; the server never loads them.
- The browser scripts the pages link are written under `dist/_whippet/` only when a page can use them: the runtime and client bundles, the navigation script, the app helpers script (`data-autosave`, `refresh every`, `.undo`, ...), the toasts script with `toasts: true`, and the shortcuts script when a template or Markdown page has a `data-shortcut`. The built server reads them and never bundles from source. `--static` copies them next to the pages.

### Starting the server

`whippet start` runs `dist/server.js` in production mode. `bun dist/server.js` does the same without the CLI, which is handy in a container that only holds `dist/`. Without a build, `whippet start` says to run `whippet build` and exits with status 1.

### One executable

`whippet build --compile` builds as usual and then compiles `dist/server.js` into one file, `dist/server` (`dist/server.exe` on Windows), with Bun's single-file executables. Everything else in `dist/` is embedded: `public/` with the prerendered pages and their compressed variants, the stylesheets, the browser runtime for live components, and the config. The machine that runs it needs neither Bun nor `node_modules`.

- It serves exactly like `whippet start` and reads the same variables (`PORT`, `HOST`, `WHIPPET_SECRET`), plus a `.env` file in its working folder. It does not read `bunfig.toml`.
- `--target` builds for another platform: `bun-linux-x64`, `bun-linux-arm64`, `bun-linux-x64-musl` and `bun-linux-arm64-musl` (Alpine), `bun-windows-x64`, `bun-windows-arm64`, `bun-darwin-x64` and `bun-darwin-arm64`. Bun downloads the runtime for that platform while building.
- At its first start, the executable copies its files into a folder of the system's temp directory (`TMPDIR`, or `TEMP` on Windows) named after the build, and serves from there. The temp folder must be writable; folders of older builds are left for the system to clean up.
- The file is large, about 160 MB on Windows, because it contains the Bun runtime.

### A static site

When every page can be prerendered, `whippet build --static` writes only `dist/public`, which any static host can serve: every prerendered page, `404.html` from `404.whip` (and, with `i18n`, one per language prefix, such as `fr/404.html`, for hosts such as Cloudflare Pages that answer with the nearest `404.html`; GitHub Pages and Netlify use only the root one), the files from `public/`, the sitemap, the stylesheets the pages link, and `_headers` with the security headers `whippet start` would send, for hosts that read it. It refuses, before building, a project with anything that needs a server, and lists each part: `app/server.ts`, server routes in `app/api`, middleware, what modules add, and live components. `--static --without-server` builds without all of them but live components; see [server parts](/guides/static-and-spa#server-parts).

A page with parameters, such as `blog/[slug].whip`, needs its URLs in `prerender.routes` or links to them from prerendered pages; when none of its URLs was prerendered, the build fails and names the page. Any other URL of that page is a 404 on a static host. Pages render for a signed-out visitor, as with any [prerendering](/guides/prerendering). On failure `dist/` is unchanged.

### Docker

`whippet init docker` writes a `Dockerfile` and a `.dockerignore` into the project; `--force` replaces existing ones. The image builds in a first stage (`bun install --frozen-lockfile`, then `whippet build`) and keeps only `dist/` in the final one, which runs `bun dist/server.js` as the image's non-root `bun` user. Both stages use `oven/bun` pinned to the Bun version that ran the command.

- The secret is never part of the image: pass it when the container runs, `docker run -e WHIPPET_SECRET=… -p 3000:3000 my-site`. A build that prerenders also needs it, as a build secret: `docker build --secret id=WHIPPET_SECRET,env=WHIPPET_SECRET -t my-site .`
- Inside a container the server cannot see which host port `-p` maps to it, so `whippet start` prints the container's address (`http://0.0.0.0:3000/`) and says to open the mapped port: with `-p 8080:3000`, that is `http://localhost:8080/`.
- The image's `HEALTHCHECK` requests `/_whippet/health`, so set `health: true` in the config.
- The project needs a `bun.lock`. A project inside a monorepo needs its own `COPY` lines; treat the file as a starting point.
- Until whippet-lang is published, a project made with `create-whippet --local` installs it from the checkout, a folder the image cannot see, so `bun install` fails in the first stage. Pack the package into the project and copy it into the image: run `bun pm pack --destination <project>/vendor` in the checkout's `packages/whippet`, then `bun add ./vendor/whippet-lang-0.0.0.tgz` in the project, and add `COPY vendor ./vendor` after the `COPY package.json bun.lock ./` line of the `Dockerfile`. `whippet init docker` reminds you when the dependency points outside the project.

### Deploying to Vercel

`whippet build --preset vercel` writes Vercel's [Build Output API](https://vercel.com/docs/build-output-api) to `.vercel/output` instead of `dist/`. Vercel serves the static files from its CDN and sends every other request to one function that runs the built server on Bun:

```text
.vercel/output/
  config.json                 routes, page paths, cron jobs
  static/                     public/ with the prerendered pages, and the hashed files under _whippet/
  functions/__whippet.func/   the whole build, run by Bun: every other request
```

No `vercel.json` is needed. To deploy from your machine or CI, link the folder to a Vercel project once (`bunx vercel@69.2.0 link`), then build and upload the output as it is:

```bash
bunx whippet build --preset vercel
bunx vercel@69.2.0 deploy --prebuilt
```

With Vercel's Git integration, set the project's **Framework Preset** to **Other** and its **Build Command** to `bunx whippet build --preset vercel`; Vercel uses the `.vercel/output` the command writes. The build needs Bun 1.5, and Vercel's build image has an older Bun, so install it with npm and put it first on `PATH`, as the docs site does: **Install Command** `npm install --prefix .vercel-bun --no-save bun@1.5.0 && PATH="$PWD/.vercel-bun/node_modules/.bin:$PATH" bun install --frozen-lockfile`, and **Build Command** `PATH="$PWD/.vercel-bun/node_modules/.bin:$PATH" bun x whippet build --preset vercel`.

- **Environment:** set `WHIPPET_SECRET` (and every variable the config reads) in the Vercel project. A build that prerenders reads them too.
- **The function** runs on Vercel's Bun runtime, `1.4.x` by default. To pick `1.x` or a region, add `"bunVersion"` or `"regions"` to a `vercel.json`; the build reads those two keys and refuses a value Vercel would not take. Responses stream, so [streamed pages](/guides/streaming) arrive in parts as on any server. A request may run for 300 seconds by default.
- **Static files** are answered before the function: `public/`, every prerendered page at its path without `.html`, and the stylesheets, images and client bundles under `/_whippet/`, which are cached for a year. They get the app's security headers and the `headers` of matching [route rules](/guides/caching-and-route-rules). Other hashed files the function serves, such as the browser runtime, are kept by Vercel's CDN too.
- **Scheduled tasks** become Vercel Cron Jobs: each `scheduledTasks` expression calls `GET /_whippet/cron/<n>` on the production deployment, in UTC. Set `CRON_SECRET` in the project; Vercel sends it, and the function refuses every cron request without it. Hobby plans run cron jobs once a day at most, and Vercel may deliver a run twice, so with shared storage the same lock as on a server keeps a run from happening twice.
- **The client address** comes from Vercel's `x-real-ip` header, which Vercel sets itself, so rate limits count each visitor.
- `bun .vercel/output/functions/__whippet.func/server.js` serves the function locally on `PORT`, to try it before deploying.

The build prints a warning for each feature that cannot run in a function, and still succeeds:

| Feature | On Vercel | Use instead |
| --- | --- | --- |
| SQLite files, `fs` storage, `diskUploads()` | The disk is read-only apart from `/tmp`, and each instance has its own. | Postgres, a `redis` or `postgres` storage driver, `s3Uploads()` |
| Memory storage, the page cache, rate limits | Kept per instance and lost when it stops. | A `redis` or `postgres` mount |
| Jobs, email, listeners, notifications | Job workers never run in a function. | A Redis queue and `whippet jobs work` on a server of its own |
| WebSocket routes (`socket.ts`) | Functions do not accept WebSocket connections. | A separate server |
| Live updates (`realtime`) | Streams end at the maximum duration; a memory broker reaches one instance. | `realtime: { broker: "redis" }` |
| `scheduledTasks` | Run by Vercel Cron Jobs, not timers. | Set `CRON_SECRET` |

The function holds the whole build but no `node_modules`. A package the server bundle would import as it starts, such as a library the build leaves out of the bundle (`typescript`, `prettier`) imported by a server route, would stop it before it answers anything, so the build fails instead, naming the package and the chain of imports that reaches it. Import such a package with `await import(...)` where it is used, or leave it out of the server. Content collections need nothing of the kind: their Markdown is compiled by the build, and the function reads it from the bundle.

### Health checks

With `health: true` in the config, `GET /_whippet/health` answers `200` with `{ "status": "ok", "buildId": "…", "uptime": 12.5 }` and `Cache-Control: no-store`. It runs before sessions, middleware and routing, so it sets no cookie and stays cheap. `buildId` is the same on every instance started from one build, which tells you which build an instance runs. It is off by default because it shows the build id and uptime to anyone. The path follows the config's `path`.

Two more endpoints are for orchestrators: `/_whippet/health/live` answers 200 while the process runs, and `/_whippet/health/ready` answers 503 while the server starts, drains or is at capacity. Point liveness probes at the first and readiness probes at the second; see [Scaling](/guides/scaling#overload-and-readiness).

### Monitoring

Three things tell you how a deployed site is doing:

- **Health:** point the load balancer or orchestrator at `/_whippet/health/ready` and `/_whippet/health/live` (above).
- **Logs:** in production the console channel writes one JSON object per line to stdout and stderr, which Docker, systemd and most platforms collect as they are. Every record of a request carries its `requestId`, the id the error page shows. See [Logging](/guides/logging).
- **Traces and metrics:** set `telemetry` and run an [OpenTelemetry Collector](https://opentelemetry.io/docs/collector/) (or point `OTEL_EXPORTER_OTLP_ENDPOINT` at a hosted backend) to see where each request spends its time, down to the queries and outgoing calls. For Prometheus, turn on `telemetry.metrics.endpoint` with a `token` and scrape `/_whippet/metrics`; with several workers one scrape covers all of them. See [Observability](/guides/observability).

A first alert worth having: the share of `5xx` answers in `http_server_request_duration_seconds_count`, and its 95th percentile by `http_route`. When a trace starts at Whippet its trace id is the request id, so the id a visitor reports finds the trace and the log records alike.

### Stopping gracefully

On SIGTERM or SIGINT, `whippet start`, `bun dist/server.js` and the executable stop accepting connections, let the requests in flight finish, run the app's `onStop` hooks and exit. Requests still open after `WHIPPET_SHUTDOWN_TIMEOUT` milliseconds (8000 by default, under the 10 seconds `docker stop` waits) are closed. A second signal exits at once. Raise the timeout where the platform waits longer, such as the 30 seconds of Kubernetes.

## Options

The built server reads these environment variables:

| Variable | Default | What it does |
| --- | --- | --- |
| `WHIPPET_SECRET` | none | The secret, when the config reads it from there (as the examples do), or when there is no config file. Without it the server refuses to start. |
| `PORT` | `3000` | The port to listen on. `whippet start --port` overrides it. |
| `HOST` | `0.0.0.0` | The address to listen on: all interfaces by default. Use `127.0.0.1` behind a proxy on the same machine. |
| `NODE_ENV` | `production` | Set to `production` when unset, for libraries that read it. The built server is in production mode either way, unless the config sets `production`: error details are hidden and the session cookie is `__Host-`. |
| `WHIPPET_SHUTDOWN_TIMEOUT` | `8000` | Milliseconds that requests in flight get to finish after SIGTERM or SIGINT before the server closes them; see [stopping gracefully](#stopping-gracefully). |
| `WHIPPET_WORKERS` | one process | A number or `auto`: runs that many workers sharing the port, like `whippet start --workers`. See [Scaling](/guides/scaling). |

Values read from `Bun.env` in the config are read when the server starts, not when it is built, so one build can run with different secrets in staging and production.

The build takes these flags and config keys:

| Flag or key | What it does |
| --- | --- |
| `whippet build --compile` | Also compiles one executable, `dist/server` (see [one executable](#one-executable)). |
| `--target` | The platform of the executable, such as `bun-linux-x64`. |
| `whippet build --static` | Writes only `dist/public`, for a static host. |
| `whippet build --preset vercel` | Writes `.vercel/output` for Vercel (see [deploying to Vercel](#deploying-to-vercel)). |
| `whippet init docker --force` | Replaces an existing `Dockerfile` and `.dockerignore`. |
| `health: true` | Turns on `GET /_whippet/health`, `/_whippet/health/live` and `/_whippet/health/ready`. |
| `whippet start --workers <n>` | Runs N workers that share the port (Linux); `auto` is one per core. |

## Security

### Before you go live

- **Serve it over HTTPS.** In production the session cookie is `__Host-` with `Secure`, which browsers only store over HTTPS.
- **Keep the secret stable and shared.** Every instance needs the same secret, and it must survive restarts, or visitors are signed out. Rotate it with `secret: [newKey, oldKey]`; see [configuration](/guides/configuration).
- **Keep the Host header behind a proxy.** The cross-site check compares a request's `Origin` with its `Host` when the browser sends no `Sec-Fetch-Site`. A proxy that rewrites `Host` makes those requests fail; keep the header, or list the public origin in `crossSite.allowOrigins`.
- **Key rate limits on something real.** Behind a proxy, every request comes from the proxy's address. Give `rateLimit` a `key` that reads the client address your proxy forwards, or the account name. Its counts are kept in memory per process, or in shared storage when you mount SQLite, Redis or Postgres; see [Scaling](/guides/scaling).
- **Put server-side sessions somewhere that lasts.** `sqliteSessionStore` needs its database file on a disk that survives deploys, and one database shared by every instance; across machines, `postgresSessionStore` and `postgresAccountStore` share one Postgres database. `memorySessionStore` loses every session on restart.
- **Run the checks in CI.** `whippet check` type-checks templates; `whippet build` only compiles them.

## Limits

### What is tested

- An executable of `examples/site` for the test machine (Windows) is built and run from an empty folder: pages, a `public/` file, a server route, a prerendered page and the health check answer. Executables for other platforms are not run.
- `--static` is built from a small content site and refused for projects with server routes, live components and pages without prerendered URLs.
- No Docker image is built: the generated `Dockerfile` is parsed and checked (pinned images, only `dist/` in the final stage, non-root user, no secret in a layer), and the final stage's command and health check are run locally on a build copied to an empty folder.
- Graceful shutdown is tested in process, with a slow request that finishes and a stuck one that is closed after the timeout. Signals sent to a real container are not tested.
- The Vercel output of `examples/site` is imported the way Vercel's launcher imports it, on Windows and in Linux containers with Bun 1.4 and 1.3 and a read-only disk: pages, a form post, health checks, a refused cron request and a streamed page answer. Its `config.json` passes the route checks of Vercel's `@vercel/routing-utils`.
- The function of each `create-whippet` template (minimal, content, app) is copied to a folder without `node_modules` and imported there with `bun --no-install`: its pages answer, including the content template's blog pages and a page with a query string.

### Gaps

- `whippet build` bundles Whippet projects. An existing Elysia app that mounts pages runs from source with the loader preloaded; see [adding Whippet to an existing app](/guides/existing-app).
- Nothing has been deployed to a real host: the executable, the static output, the Docker file and the Vercel output are tested locally only, as [what is tested](#what-is-tested) says.
- On Vercel, a prerendered page is served even when the URL has a query string; the built server renders such a request instead. Prerendered pages get no Content-Security-Policy, on Vercel or from `whippet start`.
- `cache`, `swr` and `isr` route rules cache pages in the function's storage, not in Vercel's CDN, because the page cache skips visitors with cookies and a CDN cannot. Mount Redis at `cache` to share it between instances.
- Job workers do not run on Vercel, and no cron job drains the queue: a per-minute cron would fail deployments on Hobby plans.
