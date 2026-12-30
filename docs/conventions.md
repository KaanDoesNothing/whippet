# Project conventions

Whippet must feel like one product, not a pile of features. Every agent and contributor follows these rules; the
lead reviews each change against them before merging. Where existing code differs, align it when you touch it.

## Public API names

- **Define functions** create things declared once: `defineConfig`, `defineServer`, `defineRoute`,
  `defineMiddleware`, `defineModule`, `defineTask`, `defineForm`, `defineDatabase`, `defineSocket`,
  `defineTransition`. They return their argument (typed) or a small frozen descriptor, never start work.
- **Plain verbs** do things at runtime: `redirect`, `notFound`, `fail`, `dispatch`, `publish`, `cached`,
  `invalidate`, `hashPassword`, `verifyPassword`. No `useX` prefix (there are no hooks or component lifecycles);
  per-request values come from `ctx` (`ctx.session`, `ctx.i18n`, `ctx.config`, `ctx.storage`), not from globals,
  except where a module-level helper reads the request through AsyncLocalStorage, which is documented.
- **Entry points** are `whippet-lang/<area>` in lower case, one area per word: `elysia`, `bun`, `app`, `auth`,
  `session`, `content`, `i18n`, `image`, `icons`, `client`, `storage`, `forms`, `db`, `test`, `modules`, `realtime`,
  `vite`, `config`, `compiler`, `runtime`. No default exports
  except `define*` files the framework loads (`whippet.config.ts`, routes, tasks, modules).
- **Types** are PascalCase nouns without an `I` prefix; options types end in `Options`, results in `Result`.

## Configuration

- One `whippet.config.ts` with `defineConfig({...})`; the same object is the Elysia plugin's options (0004).
- Keys are camelCase nouns grouping a feature: `session`, `auth`, `i18n`, `markdown`, `content`, `prerender`,
  `navigation`, `site`, `http`, `storage`, `routeRules`, `runtimeConfig`, `scheduledTasks`, `modules`, `extends`,
  `autoImports`, `uploads`. Booleans enable a feature with defaults (`navigation: true`); an object customizes it.
  Off by default unless it is a security protection, which is on by default and can be turned off per item.
- Durations accept a number of seconds or a string like `"15m"`, `"8h"`, `"2d"` everywhere (one shared parser).
  Sizes accept bytes or `"8mb"`-style strings (one shared parser).
- Paths in config are relative to the project root. Conventional folders: `app/pages`, `app/api`,
  `app/middleware`, `app/components`, `app/content`,
  `app/locales`, `app/tasks`, `app/db`, `app/stores`, `public`. Layouts are `_layout.whip` files next to pages.
  Generated files go under `.whippet/`.
- Validation of config happens at startup with one error format: `whippet: <key>: <problem>. <fix>.`

## Errors and messages

- Compiler errors: `WHIPnnnn` codes by range (1 lexing, 2 parsing, 3 analysis, 4 security, 5 types, 6 Markdown),
  exact positions, a code frame, a suggestion, and a docs page with failing and fixed samples.
- Runtime errors thrown to developers: `TypeError`/`Error` with a message that names the thing, says what was
  wrong, and says how to fix it, in one or two plain sentences. Production responses never include details.
- CLI output: `whippet <command>: ...` prefix, exit code 0 success, 1 problems found, 2 usage error.

## Templates

- New template features use the existing attribute families (`on:`, `bind:`, `style:`, `transition:`, `in:`,
  `out:`, `animate:`) or section lines (`@server`, `@client`, `@route` lines); new syntax needs a decision record.
- Data attributes written for the runtime start with `data-w-`; author-facing ones are plain words
  (`data-persist`, `data-reload`, `data-prefetch`, `data-transition-name`).

## Docs

- Every feature has a guide in `apps/docs/app/content/docs/guides` with the same shape: one-paragraph intro, a
  checked example first, then sections "How it works", "Options", "Security" (if relevant), "Limits".
  Reference pages list every option with type, default and an example. Plain, short sentences.
- Every code sample is checked by the build. Experiment notice stays on every page.

## Code

- CLAUDE.md rules apply: strict TS, no `any`, small modules, TSDoc with an example on every public export,
  95% line coverage in compiler and server, decision records for design choices and dependencies.
