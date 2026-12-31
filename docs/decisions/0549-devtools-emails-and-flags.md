# 0549: DevTools tabs for emails and flags, examples, tests and gaps

**Status:** accepted, 2026-12-30. Part of [0540](0540-email-entry-and-config.md) and [0547](0547-feature-flags.md).

## Sections from the app process

The panel (0440) read only the trace and the routes from the app process (0441). A small registry,
`src/devtools/sections.ts`, lets features of the app process add a section: `data()` for the panel's state, `act()`
for a change, `view()` for an HTML document. The engine registers the Emails and Flags sections only when tracing is
on, that is only under `whippet dev`, and imports them lazily, so production code never loads them.

- The app's data endpoint (`/__whippet/devtools/data`, token-guarded) now answers `{ trace, routes, sections }`, a
  `POST` with `{ section, ... }` for actions, and `?view=<section>&...` for views.
- The dev server forwards `POST /__whippet/devtools/act` (local, same-origin, JSON only, like `open`) and
  `GET /__whippet/devtools/view` with its token. Views are served with
  `Content-Security-Policy: sandbox; default-src 'none'; img-src * data:; style-src 'unsafe-inline'`, and the panel
  shows them in an `iframe sandbox`, so an email's markup never runs with the page's origin.
- The panel's header comment said it only reads. The Flags tab is the one exception: it sets and clears overrides
  for everyone, in development only. The comment says so now.

## Emails tab

Lists the `.whip` files of `email.templates` (`app/emails`) and previews one with props from `app/emails/samples.ts`
(`export default { Welcome: { ... } }`), as HTML or as plain text. Only names found in that folder are imported, so
the view cannot load any other file. A template that throws shows the error instead. Below, the messages kept in the
dev outbox (0546), each viewable the same way.

## Flags tab

Every flag with its rules (`default`, rollout percentage, `allow`/`deny` strings, functions shown as `(function)`,
`public`, the number of identity overrides) and On / Off / Clear buttons.

## Examples and tests

- `examples/site`: `app/emails/ConfirmSignup.whip` with samples, `app/flags.ts` with a `signup` flag, a sign-up
  section on the home page and `POST /api/signup` behind it, sending the confirmation through `ctx.email`.
  `test/signup.test.ts` turns the flag on and reads the email from the outbox. The flag is off by default, so the
  drop-in comparison (same-pages) sees the same HTML.
- `packages/whippet/test/email` (rendering, inliner, text, messages, SMTP against a fake server, HTTP providers,
  mailer, queue, DevTools sections) and `test/flags` (definitions, bucketing, rule order, overrides, `ctx.flags` in
  a test app, the engine under tracing, `whippet flags`). Coverage of the new modules is 95% of lines or more.

## Gaps

Attachments and inline images; SMTP pooling, `SMTPUTF8` and OAuth2; an SES HTTP adapter (SigV4); per-locale
rendering of an email outside a request (it renders in the ambient locale of the request that sends it); flag
variants; a lock for queue entries shared by several processes; a CLI to inspect the queue.
