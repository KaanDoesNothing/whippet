# 0545: HTTP email providers without SDKs

**Status:** accepted, 2026-12-30. Part of [0540](0540-email-entry-and-config.md).

Providers' SDKs are thin wrappers over one POST. `httpTransport({ name, url, headers, body, id })` is that POST with
`fetch`: an object body is sent as JSON, `URLSearchParams` or `FormData` as a form; `id` reads the message id from the
answer (default: a JSON `id`). Answers 429 and 5xx, network failures and the 30 s timeout are transient (0542).

`providerTransport(name, options)` maps a message onto four public APIs, written from their documentation:

| Provider | Request                                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------------------------ |
| Resend   | `POST https://api.resend.com/emails`, bearer key, JSON (`from`, `to`, `cc`, `bcc`, `reply_to`, `headers`).         |
| Postmark | `POST https://api.postmarkapp.com/email`, `X-Postmark-Server-Token`, JSON with `MessageStream` (`outbound`).       |
| SendGrid | `POST https://api.sendgrid.com/v3/mail/send`, bearer key, `personalizations`; the id is the `X-Message-Id` header. |
| Mailgun  | `POST https://api[.eu].mailgun.net/v3/<domain>/messages`, basic auth `api:<key>`, form fields, `h:` headers.       |

Each also has a URL form for `WHIPPET_EMAIL_TRANSPORT` (0540). **Amazon SES** is not an HTTP adapter: its API needs
SigV4 request signing, which would be the largest piece of code here for one provider, while SES's SMTP interface
works with the SMTP transport (0544) and an `smtp://` URL. The guide shows that line.

Error messages hold the status and at most 300 characters of the answer, never the request's headers, so keys do not
reach logs.
