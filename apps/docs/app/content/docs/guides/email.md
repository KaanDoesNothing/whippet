---
title: Email
description: "Emails as .whip components with inlined styles and a plain-text version, sent with sendEmail() or ctx.email through SMTP or an HTTP provider, kept in an outbox in tests and development."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

An email is a `.whip` component in `app/emails`. Whippet renders it with its `@style` CSS inlined, adds a plain-text version, and sends it through SMTP or an email provider's HTTP API. Send your first email with one line of config and one call:

::Snippet(file="framework/email-first.ts")

The template is an ordinary component. Its `title` element becomes the subject, and a `meta(name="preheader")` the line inbox lists show after it:

::Snippet(file="framework/app/emails/Welcome.whip")

Under `bun test` and `whippet dev` nothing is delivered: messages go to an outbox you can read in tests and see in the DevTools. In production, set one environment variable:

::Snippet(file="framework/email-env.sh")

The example site sends a sign-up confirmation this way, from a [job](/guides/queues-and-jobs) queued when someone signs up:

::Snippet(file="examples/site/app/jobs/confirm-email.ts")

## How it works

1. `sendEmail(Component, props, { to })` from `whippet-lang/email`, or `ctx.email.send(...)` in a request, renders the component. It works the same in actions, server routes, form handlers and tasks.
2. The rendered HTML is parsed, and every `@style` rule whose selector can be matched on the server (types, classes, ids, attributes, descendant and child combinators) is written into the `style` attribute of the elements it matches, in cascade order. `var(--x)` is replaced by the custom property's value. Rules that cannot be inlined, such as `@media (prefers-color-scheme: dark)` and `:hover`, stay in one `<style>` element for the clients that read it.
3. A template without its own `html` element is placed in a centred, 600 px table, which every mail client lays out alike. Tables get `role="presentation"` and zero padding, spacing and borders; images get `border="0"` and an empty `alt` when they have none. The head gets the charset, the viewport, and `color-scheme` meta tags, so clients that support dark mode use the email's own dark styles instead of inverting its colors.
4. The plain-text version is made from the HTML: paragraphs, list items with a dash, links as `text (url)`, images as their `alt` text, table rows on their own lines.
5. Every address, the subject and every extra header are checked, then the message goes to the transport. A transient failure (a timeout, an SMTP `4xx` reply, an HTTP `429` or `5xx`) is tried again twice, after about one and four seconds.

`renderEmail()` gives you the result without sending it, for a preview page or a provider you call yourself:

::Snippet(file="framework/email-render.ts")

### In the recipient's language

An email sent during a request renders in that request's locale: `t()`, `locale()` and `whippet-lang/format` inside the template use it. A task, a job or a script has no request, so pass the locale, for example the one you stored for the user: `sendEmail(Welcome, props, { to, locale: user.locale })`, or `renderEmail(Welcome, props, { locale: "de" })`. It must be one of the `i18n` config's `locales`, and the app's catalogs are used. The document's `lang` follows the locale unless you pass `lang`.

### In tests and development

Under `bun test` (and anywhere outside production) the mailer keeps messages in an in-memory outbox. `mailer().outbox` lists them, and `last(address)` finds the latest one to an address:

::Snippet(file="framework/email-test.ts")

Under `whippet dev`, the terminal says when a message was kept, and the DevTools' **Emails** tab shows it. The same tab previews every template in `app/emails` with props from `app/emails/samples.ts`, as HTML or as plain text:

::Snippet(file="framework/app/emails/samples.ts")

To really send from development, for example to a local catcher such as Mailpit, set `outbox: false` and a transport.

## Options

The `email` option of `whippet.config.ts`:

::Snippet(file="framework/config-email.ts")

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `from` | address | required | The sender: `"hello@acme.test"`, `"Acme <hello@acme.test>"` or `{ name, address }`. |
| `transport` | URL, provider or transport | `WHIPPET_EMAIL_TRANSPORT` | Where messages go. Required in production. |
| `replyTo` | address | none | A default `Reply-To`. |
| `outbox` | boolean | `true` outside production | Keep messages in memory instead of sending them. Production always sends. |
| `retries` | number | `2` | Tries after a transient failure. |
| `backoff` | duration or `{ type, delay, max, factor }` | `{ delay: "1s", factor: 4, max: "1m" }` | The wait before each retry of a direct send, the same shape as a [job's backoff](/guides/queues-and-jobs): 1, 4 and 16 seconds by default. |
| `maxSize` | bytes or `"10mb"` | `"10mb"` | Largest message, HTML and text together. |
| `maxRecipients` | number | `50` | Most recipients of one message across `to`, `cc` and `bcc`. |
| `queue` | boolean or `{ interval, retries }` | off | Send through the job queue: `send` returns once the message is queued. |
| `templates` | folder | `"app/emails"` | The templates the DevTools preview. |

The options of `send` and `sendEmail`: `to` (required), `cc`, `bcc`, `from`, `replyTo`, `subject` (else the template's `title`), `preheader` (else its `meta(name="preheader")`), `headers` (such as `List-Unsubscribe`), `context` (`ctx` inside the template), `locale` (see below) and `queue: false` to skip the queue for one message.

### Transports

| Value | Sends with |
| --- | --- |
| `smtp://user:password@host:587` | SMTP with `STARTTLS`, which is required unless the host is this machine; `?requireTLS=false` turns that off. |
| `smtps://user:password@host` | SMTP over TLS from the first byte, port 465 by default. |
| `resend://KEY` | Resend's HTTP API. |
| `postmark://TOKEN` | Postmark's HTTP API (the `outbound` stream). |
| `sendgrid://KEY` | SendGrid's v3 HTTP API. |
| `mailgun://KEY@DOMAIN?region=eu` | Mailgun's HTTP API; leave out `region` for the US. |
| `{ provider, apiKey, ... }` | The same providers with options: `domain` and `region` for Mailgun, `stream` for Postmark. |
| `"test"` | The in-memory outbox, even in production. |

Amazon SES works through its SMTP interface with an `smtp://` URL. For another provider, or several mailers in one app, build them yourself:

::Snippet(file="framework/email-transports.ts")

A transport is an object with a `name` and `send(message)`, so anything else takes a few lines.

### The queue

With `queue`, a message becomes the built-in [job](/guides/queues-and-jobs) `email:send` on the queue `email`, and the app's job workers deliver it. A failed try waits 1, 4, 16 `interval`s (10 seconds by default) and so on, up to six hours; after `retries` more tries (7, so 8 in all), or a failure that will not pass, the job is kept with the failed jobs (`whippet jobs failed`, the DevTools Jobs tab) and the server logs why. Which processes deliver is the `jobs` option's choice: share the queue with `jobs: { backend: "sqlite" }` or `"redis"` when several processes send. `worker` is still accepted and has no effect. Under `whippet dev` and in tests the queue is skipped and messages go to the outbox.

## Security

::Callout(title="Header injection is refused" tone="note")
  Addresses, names, the subject and extra headers cannot contain line breaks, so a value from a form can never add a recipient or a header. Addresses must be plain `local@domain`, with internationalized domains in their `xn--` form.

- Template values are escaped like on any page. Keep links absolute: mail clients have no base address. From a job or a task, build them with [`siteUrl(path)`](/guides/head-and-seo#links-outside-a-request).
- SMTP sends a password only over TLS, except to a server on this machine. TLS certificates are checked.
- Error messages name the status and at most 300 characters of a provider's answer, never the API key or the password. Put keys in the environment, not in the config file.
- The DevTools preview an email in a sandboxed frame without scripts, and only under `whippet dev`.

## Limits

- No attachments yet, and no inline images: link to files instead. Large messages are refused at `maxSize`; keep HTML under about 100 KB, or Gmail clips it.
- Each SMTP message opens its own connection; there is no pool. For high volume, use a provider's HTTP API.
- Addresses with non-ASCII local parts (SMTPUTF8) are refused.
- The inliner knows the selectors listed above. Pseudo-classes, sibling combinators and attribute operators other than `=` and `~=` stay in the `<style>` element, which some clients drop.
- Live components cannot be emails: there is no page for their actions.
- The queue delivers at least once: a worker that stops after sending but before removing the job sends that message again.
