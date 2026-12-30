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
- Send `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-Frame-Options: SAMEORIGIN` and `Cross-Origin-Opener-Policy: same-origin` on every response, each one
  configurable. A Content Security Policy is opt-in (`securityHeaders.contentSecurityPolicy`) until the browser
  runtime no longer needs `'unsafe-eval'` (milestone 9).
- Serve `public/` files only by plain names whose real path stays inside the directory and is not hidden.
- Check dependencies with `bun audit` in CI.
- Later milestones: live-component snapshots are **signed, not encrypted** (users can read them) and can be
  replayed until they expire, so actions must check permissions and current data themselves.

The threat model is in the docs site under Concepts → Security model, and each point above has a test. The
parsers that read attacker input (session cookies, signatures, snapshots, URLs, styles, static paths, Markdown and
CSS) are also fuzzed with seeded random input in `packages/whippet/test/security/fuzz.test.ts`. The latest review,
done by the same AI that wrote the code and not an independent audit, is
[decision 0200](docs/decisions/0200-security-review.md).

## Reporting a problem

Please open a GitHub security advisory on this repository ("Security" tab → "Report a vulnerability") rather
than a public issue. There is no bounty; you will be credited in the fix if you want.
