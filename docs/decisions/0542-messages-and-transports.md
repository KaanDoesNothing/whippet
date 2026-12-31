# 0542: Messages, transports and retries

**Status:** accepted, 2026-12-30. Part of [0540](0540-email-entry-and-config.md).

- **A checked message.** `createMessage` turns the inputs into an `EmailMessage`: parsed mailboxes, the subject,
  HTML, text and extra headers. Every check (0543) happens here, once, so transports never see unchecked values.
- **A transport is `{ name, send(message) }`.** Small enough that a provider without an adapter takes a few lines,
  and a test can pass its own. Built in: SMTP (0544), HTTP providers (0545) and the in-memory outbox (0546).
- **MIME for SMTP.** `multipart/alternative` with the text part first and the HTML part second, both UTF-8 in base64
  lines of 76 characters (simpler and safer than quoted-printable, and never needs `8BITMIME`). Non-ASCII subjects and
  names are RFC 2047 encoded words. `Bcc` is never written into the headers. The `Message-ID` is a random UUID at the
  sender's domain.
- **Retries.** `EmailDeliveryError` carries `transient`. Timeouts, dropped connections, SMTP `4xx` and HTTP `429`
  and `5xx` are transient; SMTP `5xx` and other HTTP errors are not, and neither are Whippet's own `TypeError`s (a bad
  address will be bad again). The mailer tries transient failures again `retries` times (2), waiting `retryDelay`
  (1 s) times 4^n with ±25% jitter, so many messages that failed together do not retry together.
- **Limits.** 10 MB per message (HTML and text) and 50 recipients by default, both options. Bigger content should be
  a link.
- **Attachments are left out** of this first version (listed in the guide's limits). They need a size budget, MIME
  parts and provider mappings of their own.
