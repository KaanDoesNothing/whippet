# 0540: `whippet-lang/email`, the `email` option and `sendEmail()`

**Status:** accepted, 2026-12-30. Implements item 3 of [0016](0016-ui-kit-and-app-helpers.md). The user asked for
"easy integration for sending mails", so the shortest path got most of the weight.

## The shape

- **One option.** `email: { from }` in `whippet.config.ts` is enough. The transport defaults to the
  `WHIPPET_EMAIL_TRANSPORT` environment variable (the `WHIPPET_` prefix of runtime config, 0415), written as one URL:
  `smtp://user:pass@host:587`, `smtps://...`, `resend://KEY`, `postmark://TOKEN`, `sendgrid://KEY` or
  `mailgun://KEY@domain?region=eu`. An object (`{ provider, apiKey }`) or a transport object also works.
- **One call.** `sendEmail(Component, props, { to })` from `whippet-lang/email`, usable from actions, server routes,
  tasks and form handlers, because it reads the app's mailer from a module registry, like `storage()` (0405). In a
  request the same mailer is `ctx.email`, hidden from spreading like `ctx.storage`. `mailer()` returns it, for tests.
- **`defineMailer({ from, transport, ... })`** makes a mailer outside config (scripts, a second sender). Following the
  conventions it starts no work: nothing connects before the first message.
- **Where it lives.** The engine (0409) creates the mailer from the plugin's options, so `whippet task run` gets it
  too, and starts and stops the queue worker (0546) with the app.

## Reserved context fields

`ctx.email` and `ctx.flags` (0548) are only reserved when the app uses the option. An app whose own context already
has an `email` field (a user's address is a common one) keeps working until it turns email on, and then gets the same
startup-style error as `config` and `storage`: rename the field. Without the option, reading `ctx.email` throws
"there is no mailer" with the line to add.

## Production without a transport

The mailer refuses to start in production without a transport: a deploy that forgot the variable fails at startup,
not on the first sign-up. Outside production the outbox is used (0546), so a project runs without any setup. The
example site sets `transport: Bun.env.WHIPPET_EMAIL_TRANSPORT ?? "test"` so `whippet start` works in the repository's
checks; its comment says a real app leaves it out.
