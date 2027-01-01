# Whippet

**Lean templates. Live by default.** An indentation-based template language and framework for
[Bun](https://bun.sh) and [Elysia](https://elysiajs.com), with typed props, precise compile errors and secure
defaults.

> [!WARNING]
> **This is an experiment.** Whippet exists out of curiosity, to see what AI can do. The design brief was written
> by a person; the compiler, tooling, tests, docs and design decisions are written by
> [Claude Code](https://claude.com/claude-code), working through the milestones with several agents in parallel.
> Nothing is published to npm, APIs change without notice, and it is **not for production use**.

```pug
@import StatTile from "./StatTile.whip"

@props
  name: string = "world"
  orders: number

h1 Hello {name}
section.tiles(aria-label="Key figures")
  StatTile(label="Orders" value={orders.toLocaleString("en-US")})
p.note(title="Greeting for {name}") Plain HTML from the server. No JavaScript on this page.
```

## What it is

- **A template language.** Pug-like indentation, `.class` and `#id` shorthand, typed `@props`, `@if`, `@for` and
  `@match`, components, slots and layouts. Every value is escaped for its context: text, attributes, URLs, styles
  and JSON.
- **Compiled, with real errors.** A `.whip` file compiles to a TypeScript module. Errors have a stable code, the
  exact line and column, a code frame and a suggestion, and the parser reports several at once.
- **Typed end to end.** `whippet check` type-checks every expression in its real scope. A misspelled prop fails at
  its line and column, both in templates and in the TypeScript routes that render them:

  ```text
  error WHIP5002: StatTile has no prop named "lable".
    --> views/Overview.whip:7:12
     |
   7 |   StatTile(lable="Orders" value={orders.toLocaleString("en-US")})
     |            ^^^^^
     = help: Did you mean "label"?
  ```

- **A framework on Elysia.** File routes under `app/pages`, nested layouts, `@route` loads with validated params,
  encrypted sessions, sign-in helpers, cross-site request checks, and `whippet dev`, `build` and `start`. Or drop
  it into an existing Elysia app with `app.use(whippet({ ... }))`.
- **Tooling.** An ESLint plugin with template rules, a Prettier plugin behind `whippet fmt`, and a VS Code
  extension with highlighting, diagnostics, types, completion and formatting.
- **Live components.** `@server` state kept in a signed snapshot, actions called from the browser with validated
  arguments, and DOM morphing that keeps focus and typed text. See `examples/todo`.
- **Content and styles.** Markdown pages and typed content collections, `@markdown` blocks, scoped `@style` with
  SCSS, Sass, Less, PostCSS or Tailwind, and prerendering to static HTML.
- **More framework.** `app/api` JSON routes, middleware, `error.whip`, head and SEO tags, `sitemap.xml`,
  compression and caching, security headers, `create-whippet` starters, an OAuth add-on and a VS Code language
  server.
- **Client state.** `@client` state, `show`, modals, shared stores, and SPA-style navigation, compiled to plain
  functions ahead of time so pages work under a strict Content Security Policy.
- **The admin example.** The brief's acceptance test runs as written: sign-in without JavaScript, two roles, live
  search, sorting and paging, an edit dialog and concurrent order changes, with every checklist item checked in
  Playwright. See `examples/admin`.
- **Animations.** `transition:fade`, `in:`/`out:`, class-based and custom transitions, and `animate:flip` for
  keyed lists, through the Web Animations API.
- **A small runtime of its own.** Signals, a deep reactive proxy and a keyed DOM morph, about 10 kB gzipped with no
  dependencies. Nothing is evaluated from strings, so every page works under `script-src 'self'` without
  `'unsafe-eval'`, and every browser test runs under such a policy.
- **Since milestone 9.** Streamed pages with `@await` and deferred loads, compound components, models and
  migrations with N+1 warnings, Postgres pools and read replicas, jobs, events and notifications, OpenTelemetry
  traces, metrics and logs (OTLP JSON or protobuf), request limits, CDN cache tags, `whippet build --preset vercel`
  and `whippet bench` for load tests. The [docs](apps/docs/app/content/docs/guides) have a guide for each.
- **Next:** the production-readiness list in
  [docs/plans/after-milestone-9.md](docs/plans/after-milestone-9.md).

## Status

| #   | Milestone                                                                    | State |
| --- | ---------------------------------------------------------------------------- | ----- |
| 1   | Compiler core, static HTML, escaping, diagnostics, Bun loader, Elysia        | Built |
| 2   | `whippet check`, typed props, ESLint plugin, formatter, highlighting         | Built |
| 3   | Framework: config, file routes, layouts, `@route`, sessions, dev and build   | Built |
| 4   | Markdown pages and content, `@style` with preprocessors, Tailwind, prerender | Built |
| 5   | Live server state: `@server`, signed snapshots, actions, morphing            | Built |
| 6   | Client state: `@client`, `show`, `pending`, modals, events                   | Built |
| 7   | The complete admin example passing its Playwright checklist                  | Built |
| 8   | Remaining lint rules, full docs, playground, `create-whippet`, VS Code       | Built |
| 9   | A signals runtime that works under a strict Content Security Policy          | Built |

Plans live in [docs/plans](docs/plans). Every design choice and every dependency has a record in
[docs/decisions](docs/decisions); start with [0004](docs/decisions/0004-full-framework-scope.md) (framework scope)
and [0008](docs/decisions/0008-continuous-milestones.md) (how the milestones are built).

## Try it

You need [Bun](https://bun.sh) 1.5.0 or later. Nothing is on npm, so work from a checkout:

```bash
git clone https://github.com/KaanDoesNothing/whippet.git
cd whippet
bun install
bun run docs:dev            # the docs site, itself written in Whippet, at http://localhost:4321
```

Bun may say `Blocked 1 postinstall` for `@parcel/watcher`: that is fine, the package ships prebuilt binaries.

Run the fresh-project example:

```bash
cd examples/site
WHIPPET_SECRET="$(openssl rand -hex 32)" bun run dev
```

In PowerShell, which has neither that syntax nor `openssl`, set the secret first:

```powershell
$env:WHIPPET_SECRET = bun -e "console.log(crypto.getRandomValues(new Uint8Array(32)).toHex())"
bun run dev
```

### Start your own project

`create-whippet` writes a new project outside the checkout. Until the packages are published, run it from the
checkout with `--local`, which points the project at the checkout's `packages/whippet`. From the folder that holds
your clone:

```bash
bun whippet/packages/create-whippet/src/cli.ts my-app --local whippet/packages/whippet
cd my-app
bun run dev                 # http://localhost:3000, with a random secret already in .env
```

`--template content` or `--template app` pick the other starters; see
[create a project](apps/docs/app/content/docs/create-a-project.md). The project gets a copy of the checkout's
package, so after `git pull` in the checkout, run `bun install` in the project again. Then follow the
[tutorial](apps/docs/app/content/docs/tutorial.md).

| Example           | What it shows                                                                  |
| ----------------- | ------------------------------------------------------------------------------ |
| `examples/site`   | A fresh project: file routes, layouts, `@route`, `404.whip`, `public/`         |
| `examples/dropin` | An existing Elysia app mounting the same pages, tested to serve identical HTML |
| `examples/admin`  | The acceptance test from the brief: two roles, live tables, a dialog, orders   |

Run the admin example (sign in as `admin@example.com` with the password you choose; its data is invented):

```bash
ADMIN_PASSWORD=choose-one WHIPPET_SECRET="$(openssl rand -hex 32)" bun examples/admin/server.ts
```

## Deploying the docs (Coolify)

The docs site builds into a small Docker image (Bun builds the static site, Caddy serves it). In Coolify:

1. **New resource → Public or Private repository**, pointing at this repository and the `main` branch.
2. **Build pack:** Dockerfile. **Base directory:** `/`. **Dockerfile location:** `/apps/docs/Dockerfile`.
3. **Ports exposes:** `80`. **Health check path:** `/healthz`.
4. **Environment variables:** add `WHIPPET_DOCS_URL` with your public address (for example
   `https://whippet.example.com`) and mark it as a **build variable**; it is used for canonical links and the
   sitemap.
5. Set the domain and deploy. Coolify's proxy handles HTTPS.

To try the image locally:

```bash
docker build -f apps/docs/Dockerfile --build-arg WHIPPET_DOCS_URL=http://localhost:8080 -t whippet-docs .
docker run --rm -p 8080:80 whippet-docs
```

## Deploying the docs (behind your own Caddy)

Two ways, depending on whether you want a container.

**Proxy to the container.** Run the docs image on the same machine, listening only on `127.0.0.1:8080`:

```bash
WHIPPET_DOCS_URL=https://docs.example.com docker compose -f apps/docs/compose.yaml up -d --build
```

Then point your Caddy at it:

```caddyfile
docs.example.com {
	reverse_proxy 127.0.0.1:8080
}
```

Your Caddy handles HTTPS; the container already sets the caching and security headers, serves the Brotli copies and
answers missing pages with the docs' 404 page. Set `WHIPPET_DOCS_PORT` to use another port. To update, pull and run
the same `docker compose` command again. If the docs run in Coolify instead, add a port mapping such as
`127.0.0.1:8080:80` to the application and proxy to that.

**Serve the files directly.** Build the site and let your Caddy serve the folder, with no container:

```bash
WHIPPET_DOCS_URL=https://docs.example.com bun run docs:build
```

```caddyfile
docs.example.com {
	import /path/to/whippet/apps/docs/docs.caddy /path/to/whippet/apps/docs/dist/public
}
```

`apps/docs/docs.caddy` holds the same file serving, headers and 404 handling the image uses; the second argument is
the folder to serve.

## Deploying the docs (Vercel)

The docs are a static site, so Vercel serves them as plain files. `apps/docs/vercel.json` holds the settings:
pinned Bun 1.5.0, the build command, the output folder, clean URLs and the security and cache headers.

1. In Vercel, **Add New → Project** and import this repository.
2. Set **Root Directory** to `apps/docs`. Leave the framework preset, build and install settings alone;
   `vercel.json` sets them.
3. Optional: add `WHIPPET_DOCS_URL` with your custom domain (for example `https://whippet.example.com`).
   Without it, canonical links and the sitemap use the project's production domain.
4. Deploy. Every push to `main` then deploys to production, and pull requests get preview links. A push that
   changes nothing the docs use is skipped.

To deploy from GitHub Actions instead of connecting the repository, add the `VERCEL_TOKEN`, `VERCEL_ORG_ID` and
`VERCEL_PROJECT_ID` secrets and run the **Deploy docs to Vercel** workflow by hand. It never runs on its own.

## Repository layout

```text
packages/
  whippet/                  whippet-lang: compiler, runtime, Elysia plugin, Bun loader, CLI
  eslint-plugin-whippet/    ESLint parser and rules for .whip files
  prettier-plugin-whippet/  the formatter behind `whippet fmt`
  vscode-whippet/           VS Code extension: grammar and language server
  create-whippet/           `bun create whippet` starters
  whippet-lang-oauth/       sign-in with GitHub, Google or any OpenID Connect provider
apps/docs/                  documentation site: a Whippet project, Markdown content and Tailwind CSS
apps/playground/            the playground: compiles templates on the server (`bun run playground`)
examples/                   site, dropin, admin, todo, navigation, realtime, blog-api, spa, ui, shadcn and more
docs/
  brief.md                  the original design brief, the source of truth for syntax
  decisions/                one record per design decision
  plans/                    one plan per milestone
bench/                      compile and render benchmarks with a recorded baseline
```

## Development

```bash
bun run check        # everything CI runs: format, lint, types, tests with coverage, build, benchmarks, docs, a11y
bun run test         # bun test
bun run typecheck    # tsc, plus whippet types and check for the examples
bun run lint         # ESLint with strictTypeChecked and stylisticTypeChecked, no warnings allowed
bun run format       # Prettier
bun run bench        # compile time and render throughput against bench/baseline.json
bun run docs:build   # static docs into apps/docs/dist/public
bun run docs:a11y    # axe, 360 px and keyboard checks on every page (needs `bunx playwright install chromium`)
```

The quality bar: strict TypeScript (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, no `any`), at least
95% line coverage in the compiler and server, a fuzzed parser that never crashes or hangs, a test for every
security requirement, and accessible docs. [CONTRIBUTING.md](CONTRIBUTING.md) explains how the project is worked
on, and [CLAUDE.md](CLAUDE.md) holds the rules the AI follows.

## Security

Whippet escapes output by context, encrypts cookie sessions with AES-256-GCM, derives a separate key per purpose
from one secret, and refuses cross-site requests. It has not been audited. Read [SECURITY.md](SECURITY.md) before
relying on any of it.

## License

[MIT](LICENSE)
