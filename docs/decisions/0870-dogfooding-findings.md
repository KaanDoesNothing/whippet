# 0870: What building the tracker found

**Status:** open for the user's decisions, 2027-01-01. Item 1 of [0025](0025-dogfooding.md): `examples/tracker`, a
multi-user issue tracker built from the docs site and the public API only, reading Whippet's source only when the docs
did not say how. This record lists what that found: the bugs fixed (each with its own record and test), the small
frictions fixed in place, and the bigger ones left for a decision, with a severity and a proposal. Nothing here
changes template syntax; syntax ideas are proposals only.

Severity: **high** breaks a real app or its security, **medium** costs an app author real time or a workaround,
**low** is a papercut.

## Bugs fixed

| Record                                                 | Severity | What happened                                                                                                                                                                                                             |
| ------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [0881](0881-render-markdown-from-visitors.md)          | high     | No way to render Markdown that visitors write. The natural path, `Bun.markdown.html` with `@html`, passes `<script>` and `javascript:` links through. New `renderMarkdown()` in `whippet-lang/content`.                   |
| [0882](0882-blueprint-writes-check-the-values.md)      | high     | Blueprint `create` rules got no subject and `update` rules only the stored row, so any user could file or move rows into another team's project.                                                                          |
| (types only)                                           | low      | A blueprint `scope` could not return a `sql` fragment, so "no rows" (`sql\`1 = 0\``) did not type-check.                                                                                                                  |
| [0883](0883-imports-hidden-by-server-built-ins.md)     | medium   | `import { t } from "whippet-lang/i18n"` in a live component compiled, then every `t("key")` failed with "This expression is not callable" on Elysia's schema builder. Now WHIP2008 at the import, suggesting `translate`. |
| [0884](0884-event-current-target-typed.md)             | low      | `$event.currentTarget.value` on a `select` failed `whippet check` (possibly null, no `value` on `EventTarget`).                                                                                                           |
| [0885](0885-missing-component-imports-reported.md)     | medium   | `whippet check` passed a page that imported a `.whip` file that did not exist (the `*.whip` wildcard module took it); the page failed on request.                                                                         |
| [0886](0886-database-paths-relative-to-the-project.md) | high     | Database paths resolved against the working directory: from a monorepo's root, migrations were silently not found and the SQLite file was created elsewhere ("no such table").                                            |
| [0887](0887-bindings-next-to-browser-handlers.md)      | high     | A bound input that also had a browser-side handler (focus on `/`) lost its binding on the server: every keystroke answered 400 "not bound in the template".                                                               |
| [0888](0888-built-app-never-compiles-tailwind.md)      | high     | In a built Tailwind app the ready-made accounts pages (`/login`, `/signup`) answered 500: the server tried to compile Tailwind from a file that is not in `dist/`.                                                        |

## Fixed in place (docs and messages)

- The create-a-project page listed `signup.whip`, `login.whip` and four hand-written forms that the app template had
  replaced with the accounts pages and a model; it now lists the template's real files.
- The accounts guide said the rate limit's `max` "can be lower, never off"; it takes 1 to 100.
- The testing guide now says how end-to-end tests sign several people in: once each, then `storageState`, because all
  browsers of a test are one client for the accounts rate limit.
- The i18n guide says that `t` is the schema builder in the whole of a live component, not only in `@route`.
- The shadcn Button page says why `Button(disabled={pending(save)})` is WHIP3015 in a live component and what to write.
- `input-variants.ts` of the shadcn port said a binding cannot pass through a component call; it can (0671).

## Open findings

### 1. Authorization rules are synchronous, the data layer is not (high)

Roles in the tracker belong to a team and live in a `members` table. Rules (`definePolicy`) and a blueprint's `scope`
must be synchronous, and every query of `whippet-lang/data` is a promise, so a rule cannot read a role. The tracker
mirrors each account's memberships into the account's `data.teams` after every change (two stores, written one after
the other, so a crash in between leaves them out of step until the next change) and copies `teamId` onto every issue
so a rule sees it in the row. The docs' sample only shows a role on the user.

**Proposal:** a policy may declare `load: async (user, ctx) => extra`, run once per request before the first check and
cached on `ctx`, whose result every rule receives as a third argument; a blueprint `scope` may return a promise. Rules
stay synchronous, so templates keep calling `can()`.

**Done** in [0895](0895-policies-load-per-request.md), with `policyData` and `loadPolicies`; the tracker's copies
(`data.teams`, `issues.teamId`) are gone.

### 2. No Postgres account and session stores (medium)

With `DATABASE_URL=postgres://...` the tracker's models live in Postgres (tested against `postgres:16`), but accounts,
sessions and notifications still need the SQLite file: there is only `sqliteAccountStore`, `sqliteSessionStore` and a
SQLite notifications table. An app on several machines cannot share them.

**Proposal:** `postgresAccountStore(db)` and `postgresSessionStore(db)` taking a `defineData` Postgres object, and
`notifications.database` accepting the same.

**Done** for accounts and sessions in [0896](0896-postgres-account-and-session-stores.md), and for notifications in
[0900](0900-postgres-notifications.md); the tracker keeps its inbox in Postgres too.

### 3. `@route` has no guard, so a check is a load nobody reads (medium)

`load allowed = authorize(ctx, "projects.view", project)` is the only way to check in `@route`, and
`whippet/no-unused-state` then asks to remove it. The tracker wraps it: `allowed(ctx, ability, record)` returns the
record (`app/access.ts`).

**Proposal (API):** `authorize` returns its subject (`void` to `T`, not breaking), so
`load project = authorize(ctx, "projects.view", (await find(key)) ?? notFound())` reads naturally.
**Proposal (syntax, for the user to decide):** `guard` lines in `@route`, as in `@server`.

The API half is **done** in [0895](0895-policies-load-per-request.md): `authorize` answers its subject, and the
tracker's `allowed` wrapper is gone. The `guard` line is still for the user to decide.

### 4. Blueprint `create` cannot fill derived values (medium)

An issue's `number` is the next one in its project, computed in a transaction. `assign(ctx)` sees neither the body nor
a database and cannot be async, so the issues API offers list, show and update, and no create.

**Proposal:** `assign(ctx, values)` may be async and receives the checked body; or a `create(values, ctx)` hook that
does the insert.

### 5. Accounts pages are English only (medium)

With `i18n` on, `/de/...` pages are German but `/login`, `/signup` and the emails of the accounts system stay English
(a documented limit). An app in two languages has to replace every accounts page to translate them.

**Proposal:** the ready pages and emails read their text from the app's catalogs under `accounts.*`, with the built-in
English as the fallback.

### 6. Testing code that imports the app's `db` (medium)

`testData()` gives each test a fresh database, but app modules import the app's own `defineData` object, so a test
of `listIssues()` cannot use it. The tracker points its database at `:memory:` through an environment variable and
loads the config first (`test/setup.ts`, `test/project.ts`).

**Proposal:** a documented pattern, or `testData(models, { replace: db })` that swaps the app object's connection for
the test.

### 7. Absolute links outside a request (low)

Jobs and tasks build links for emails from `site.url`, which only requests can read (`@whippetHead`, accounts). The
tracker reads `SITE_URL` itself (`app/site.ts`).

**Proposal:** `siteUrl(path)` in `whippet-lang/app`, reading the config's `site.url`.

**Done** in [0902](0902-site-url-outside-requests.md); it throws in production without `site.url`, and the
tracker's `app/site.ts` helper is gone.

### 8. Notification data is untyped (low)

`listNotifications()` answers `data: unknown`, so the inbox template casts it. **Proposal:** `listNotifications(user,
{ type: issueActivity })` typed by the notification's `toDatabase`.

**Done** in [0903](0903-typed-notification-data.md), as proposed; the tracker's inbox has no cast left.

### 9. Smaller papercuts (low)

- A component call cannot take `#id` shorthand (WHIP2003) while an element can. The message is clear; allowing it is
  a syntax change for the user to decide.
- The i18n guide's typed-keys file fails a plain `tsc` (TS2664) in a project whose `.ts` files never import
  `whippet-lang/i18n` (only `.whip` files do); `whippet check` is fine. Adding `import type {} from "whippet-lang/i18n"`
  to the snippet fixes it.
- `whippet make:migration` writes `.snapshot.json` in a shape Prettier rewrites; the create-whippet templates could
  list it in `.prettierignore` or write it as Prettier would.
- The create-whippet app template has no `bunfig.toml` preload, which `bun test` needs to import `.whip` files (the
  testing guide says to add one). **Done** in [0904](0904-app-starter-tests.md): the app starter has the preload,
  an in-memory test setup like the tracker's, two tests and `bun run test`.
- `whippet start --workers 2` runs one worker on Windows (Bun shares a port only on Linux); it says so. Several
  processes were tested instead as two `bun dist/server.js` on two ports with `REDIS_URL`: an edit served by one
  process reached a page served by the other in about 120 ms.

## Numbers

`whippet bench` against the built tracker (`whippet start`, one worker on Windows 11, Bun 1.5.0), signed in as the
seeded owner, 40 issues:

| Page                                            | Connections | Requests/s | p50      | p99      |
| ----------------------------------------------- | ----------- | ---------- | -------- | -------- |
| `/projects/WEB` (the issue list, 54 kB)         | 20          | 182        | 105.7 ms | 188.5 ms |
| `/`, `/issues/WEB-1`, `/api/issues` in rotation | 20          | 420        | 46.8 ms  | 86.5 ms  |

Per path in the rotation: `/api/issues` p50 21.9 ms, `/issues/WEB-1` 57.6 ms, `/` 46.8 ms. Every page pays for the
layout's command menu, inbox badge (a live component with a push token) and account menu; the issue list adds four
filters and the list itself. Not profiled further.
