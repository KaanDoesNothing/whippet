# 0595: Rendering an email in a given locale

**Status:** accepted, 2026-12-30. Closes the i18n gap of [0549](0549-devtools-emails-and-flags.md).

## Problem

`t()`, `locale()` and `whippet-lang/format` read the locale of the request being answered (0293). An email sent from
a task, a job or a script had no request, so it could not be rendered in the recipient's language.

## Decision

- `renderEmail(T, props, { locale })` renders inside the app's i18n for that locale, with its catalogs (and the
  layers' catalogs, 0484). `sendEmail` and `ctx.email.send` take the same `locale` and pass it on. Without
  `locale`, the request's locale is used, as before.
- The plugin registers its i18n at startup (`setAppI18n` in `src/i18n/app.ts`), like the storage and runtime config
  registries; the last app created in a process wins.
- A `locale` without an app with `i18n`, or one not in `locales`, throws a `TypeError` that names the problem and
  the fix.
- The document's `lang` defaults to `lang`, then `locale`, then the request's locale, then `"en"`.

## Tests

`packages/whippet/test/email/render.test.ts`: a component that calls `t()` and `locale()` renders in German and in
English outside a request, `lang` follows, and an unknown locale is refused.
