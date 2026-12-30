# 0334: The guides the brief lists, with checked samples

**Status:** accepted, 2026-12-30

## Decision

Seven guides were missing from the brief's list. Each opens with a sample, and every template in it is compiled and
type-checked by the docs build:

- **Components and slots** (`guides/Panel`, `panel-use`, `local-badge`, rendered).
- **State and loads**: props, state with and without a schema, loads and client state in one table, when each
  runs, and why an action never sees a load (the compiler's WHIP3013 caught exactly that mistake in a first draft).
- **Forms and validation**: schema for shape, `fail()` for messages, accessible errors; plain forms quoted from the
  `app` starter.
- **Tables with search and paging**: the admin example's users page, reduced, with its data module.
- **Modals and toasts**: client and server dialogs, `dispatch()` and a toaster island on `window`.
- **Testing**: unit tests of a component's `render`, pages through `createApp(...).handle()`, browser tests with
  Playwright. The files are in `src/samples/framework/test` and type-checked there. They are not run: the
  framework sample project has no database or `public/` folder. Root `bunfig.toml` sets `pathIgnorePatterns` so
  `bun test` does not pick them up. The guide points at `examples/todo/test` and the tutorial test, which run.
- **Content Security Policy**: what Whippet needs (`script-src 'self'`, no `'unsafe-eval'`, `style-src 'self'` once
  built), report-only first, and what breaks a strict policy (including `style:` attributes, which `style-src`
  without `'unsafe-inline'` blocks). The security page's callout still said the runtime needed `'unsafe-eval'`,
  which has not been true since decision 0260; it now links to the guide.

"Sign-in and permissions", "styling" and "deployment" already existed (sessions, OAuth, styles, deploying).
