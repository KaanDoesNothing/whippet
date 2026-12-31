# Project conventions

Whippet must feel like one product, not a pile of features. Every agent and contributor follows these rules; the
lead reviews each change against them before merging. Where existing code differs, align it when you touch it.

## Public API names

- **Define functions** create things declared once: `defineConfig`, `defineServer`, `defineRoute`,
  `defineMiddleware`, `defineModule`, `defineTask`, `defineForm`, `defineDatabase`, `defineModel`, `defineData`, `defineSocket`,
  `defineTransition`. They return their argument (typed) or a small frozen descriptor, never start work.
- **Plain verbs** do things at runtime: `redirect`, `notFound`, `fail`, `dispatch`, `publish`, `cached`,
  `invalidate`, `hashPassword`, `verifyPassword`, `enqueue`, `emit`, `notify`. No `useX` prefix (there are no hooks
  or component lifecycles).
- **Delivery verbs** have one meaning each (decision 0621): `enqueue` runs one job later, `emit` tells every listener
  that something happened, `notify` tells people through their channels, `publish` refreshes open pages,
  `sendEmail` sends one email, and `dispatch` fires a DOM event in the browser. Do not add synonyms.
- **Per-request values** come from `ctx`: `ctx.session`, `ctx.config`, `ctx.storage`, `ctx.flags`, `ctx.email`,
  `ctx.log` (decision 0625, /reference/context). The user is `currentUser(ctx)`; the locale is `locale()` and `t()`,
  which read the request through AsyncLocalStorage. Background work gets `storage`, `config` and `log` under the
  same names.
- **Backend factories** are `<backend><Thing>`: `sqliteSessionStore`, `memoryAccountStore`, `fsDriver`,
  `redisBackend`, `smtpTransport` (decision 0623).
- **Entry points** are `whippet-lang/<area>` in lower case, one area per word: `elysia`, `bun`, `app`, `auth`,
  `accounts`, `session`, `content`, `i18n`, `image`, `icons`, `emoji`, `format`, `client`, `storage`, `forms`, `db`, `data`, `test`, `modules`, `realtime`,
  `vite`, `config`, `compiler`, `runtime`, `email`, `flags`, `jobs`, `events`, `notifications`, `log`, `telemetry`, `ui` (its components are imported by path,
  `whippet-lang/ui/Tabs.whip`, decision 0520). No default exports
  except `define*` files the framework loads (`whippet.config.ts`, routes, tasks, modules, jobs, listeners,
  notifications).
- **Types** are PascalCase nouns without an `I` prefix; options types end in `Options`, results in `Result`.

## Configuration

- One `whippet.config.ts` with `defineConfig({...})`; the same object is the Elysia plugin's options (0004).
- Keys are camelCase nouns grouping a feature: `session`, `auth`, `i18n`, `markdown`, `content`, `prerender`,
  `navigation`, `site`, `http`, `storage`, `routeRules`, `runtimeConfig`, `scheduledTasks`, `modules`, `extends`,
  `autoImports`, `uploads`, `email`, `flags`, `jobs`, `notifications`, `logging`, `telemetry`, `accounts`, `blueprints`, `live`,
  `realtime`, `head`, `fonts`, `colorMode`, `og`, `cdn` (every key: /reference/options). Booleans enable a feature with defaults (`navigation: true`); an object customizes it.
  Off by default unless it is a security protection, which is on by default and can be turned off per item.
- Durations accept a number of seconds or a string like `"15m"`, `"8h"`, `"2d"` everywhere (one shared parser, type
  `DurationString`). Sizes accept bytes or `"8mb"`-style strings (one shared parser, type `SizeString`). Both types
  come from `whippet-lang/config` (decision 0622).
- One word per meaning: `maxAge` for how long something stays valid, `timeout` for how long one try may take,
  `retries` for tries after the first, `maxBody` for a request body, `maxSize` for one file or message.
- Paths in config are relative to the project root. Conventional folders: `app/pages`, `app/api`,
  `app/middleware`, `app/components`, `app/content`,
  `app/locales`, `app/tasks`, `app/db`, `app/stores`, `app/emails`, `app/jobs`, `app/listeners`, `app/notifications`, `public`. Layouts are `_layout.whip` files next to pages.
  Generated files go under `.whippet/`.
- Validation of config happens at startup with one error format: `whippet: <key>: <problem>. <fix>.`

## Errors and messages

- Compiler errors: `WHIPnnnn` codes by range (1 lexing, 2 parsing, 3 analysis, 4 security, 5 types, 6 Markdown),
  exact positions, a code frame, a suggestion, and a docs page with failing and fixed samples.
- Runtime errors thrown to developers: `TypeError`/`Error` with a message that names the thing, says what was
  wrong, and says how to fix it, in one or two plain sentences. Production responses never include details.
- CLI output: `whippet <command>: ...` prefix on messages and summaries (listings such as diagnostics and tables stay
  bare), exit code 0 success, 1 problems found, 2 usage error (decision 0624).

## Templates

- New template features use the existing attribute families (`on:`, `bind:`, `style:`, `transition:`, `in:`,
  `out:`, `animate:`) or section lines (`@server`, `@client`, `@route` lines); new syntax needs a decision record.
- Data attributes written for the runtime start with `data-w-`; author-facing ones are plain words
  (`data-persist`, `data-reload`, `data-prefetch`, `data-transition-name`).

## Docs

- Every feature has a guide in `apps/docs/app/content/docs/guides` with the same shape: one-paragraph intro, a
  checked example first, then sections "How it works", "Options", "Security" (if relevant), "Limits".
  Reference pages list every option with type, default and an example. Plain, short sentences.
- One term per concept (decision 0626): page, live component, action, load, server route, middleware. Not "API
  route", "server component" or "loader" (Bun's loader is the only loader).
- Every code sample is checked by the build. Experiment notice stays on every page.
- British spelling in prose (`behaviour`, `colour`, `initialise`, `defence`, `cancelled`); names keep the spelling
  of the API, CSS or product they name (`colorMode`, "color mode", `text-center`) (decision 0835).
- Every public export has TSDoc with an `@example`, and every CLI option its line on `/reference/cli`; tests fail
  otherwise (decision 0835).

## Code

- CLAUDE.md rules apply: strict TS, no `any`, small modules, TSDoc with an example on every public export,
  95% line coverage in compiler and server, decision records for design choices and dependencies.
