# Security

Whippet is an unaudited experiment and is not published. Do not use it to protect real data.

## What it is designed to do

- Escape every value for its context: text, quoted attributes, URLs (unsafe schemes such as `javascript:` are
  blocked), inline styles and embedded JSON. Dynamic values in `script`, `style` and `on*` attributes are a
  compile error.
- Derive a separate key per purpose (sessions, snapshots, CSRF) from one secret with HKDF, refuse secrets shorter
  than 32 bytes, and support key rotation.
- Encrypt cookie sessions with AES-256-GCM; issue a new session id on sign-in; mark cookies `HttpOnly`,
  `SameSite=Lax` and, in production, `Secure` with the `__Host-` prefix.
- Refuse cross-site and same-site-but-cross-origin requests on unsafe methods using `Origin` and `Sec-Fetch-Site`.
- In production, answer errors with a generic message and an id, and log the details on the server.
- Later milestones: live-component snapshots are **signed, not encrypted** (users can read them) and can be
  replayed until they expire, so actions must check permissions and current data themselves.

The threat model is in the docs site under Concepts → Security model, and each point above has a test.

## Reporting a problem

Please open a GitHub security advisory on this repository ("Security" tab → "Report a vulnerability") rather
than a public issue. There is no bounty; you will be credited in the fix if you want.
