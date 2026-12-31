# 0544: A minimal SMTP client

**Status:** accepted, 2026-12-30. Part of [0540](0540-email-entry-and-config.md).

SMTP is what every provider and every self-hosted server speaks, so Whippet has its own small client instead of
leaving it to a provider module or a dependency (nodemailer is large and carries far more than we need).

## Scope

RFC 5321 with one connection per message: greeting, `EHLO`, `STARTTLS` (RFC 3207) or TLS from the first byte
(`smtps://`, port 465), `AUTH PLAIN` or `AUTH LOGIN` (RFC 4954, PLAIN preferred), `MAIL FROM` with `SIZE=` when the
server offers it, `RCPT TO` per recipient (`to`, `cc` and `bcc`, each once), `DATA` with dot-stuffing, `QUIT`.
Multi-line replies are read until the line without `-`; a line that is not a reply, or a reply longer than 64 KB,
ends the session. Every reply has a timeout (30 s), and so has the connection.

No pooling, pipelining, `CHUNKING`, `SMTPUTF8`, OAuth2 or CRAM-MD5: high volume belongs with an HTTP API (0545), and
the guide says so.

## Sockets

`node:net` and `node:tls`, which Bun implements natively. `Bun.connect` handles plain and TLS sockets well, but
upgrading an open connection for `STARTTLS` is what `tls.connect({ socket })` is documented for in both runtimes, and
the tests run a fake server that upgrades with `TLSSocket` on the same API. Before the upgrade the reply reader is
detached from the plain socket, so encrypted bytes never reach it.

## Safety

- `requireTLS` is on by default: a server that offers no `STARTTLS` gets no message. It is off for a server on this
  machine (Mailpit, MailHog), and `?requireTLS=false` turns it off for others.
- A password is never sent without TLS, except to this machine, whatever `requireTLS` says.
- Certificates are verified; `tls: { ca }` adds a private authority. The `EHLO` name is the sender's domain unless
  `name` is given, stripped to host-name characters.
- Error messages carry the command and the server's reply, never the credentials.

## Tests

`test/email/transports.test.ts` runs an in-process fake server with a self-signed test certificate (valid for
`localhost` and 127.0.0.1, used only as its own authority): `STARTTLS` then `AUTH PLAIN`, implicit TLS with
`AUTH LOGIN`, plain sending to the local machine, `requireTLS` refusals, `4xx` versus `5xx`, unknown AUTH
mechanisms, malformed replies, a silent server (timeout), a closing server and a refused connection.
