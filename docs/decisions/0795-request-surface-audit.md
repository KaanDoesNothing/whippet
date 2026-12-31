# 0795: Audit of the request-facing surface

**Status:** accepted, 2026-12-31. Item 1 of [0022](0022-loop-wave-four.md). Follows [0200](0200-security-review.md).
Like 0200, this is a review by the same AI that wrote the code, not an independent audit.

## Method

Each module that reads a request, or acts on one, was read as an attacker would, and suspected problems were
reproduced with requests against a real `whippet()` app (`app.handle`), real `Bun.serve` servers for outgoing
requests, and real files on disk (Windows 11, NTFS) before anything was changed. Each fix has a test that fails
without it, in `packages/whippet/test/security/audit.test.ts`; the attack requests that found nothing are kept in
`audit-probes.test.ts`, so they keep finding nothing.

## Findings

| #   | Severity | Where             | Problem                                                                                                                        | Outcome                                                                                                              |
| --- | -------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| 1   | Medium   | `server/fetch.ts` | Server-side `fetch` lines followed redirects from a listed origin to any host (SSRF, answer reflected in the page payload).    | Fixed, [0796](0796-fetch-line-redirects.md).                                                                         |
| 2   | Low      | `forms/flash.ts`  | A `;` in the path added attributes to the refused-post cookie's `Set-Cookie`; the clearing cookie used the request's own path. | Fixed, [0797](0797-form-cookie-path.md).                                                                             |
| 3   | Medium   | blueprint guide   | The guide said answered fields are opt-in; without `fields` every column of the model is answered, a password hash included.   | Docs fixed, [0798](0798-blueprint-answered-fields.md); `fields` required, [0815](0815-blueprint-fields-required.md). |

## Checked and found sound

- **Action endpoint.** POST only (PUT, PATCH, DELETE and GET are 404). The origin check runs on `/_whippet`,
  `/_whippet/`, other casings, `/upload` and `/events`, even with `crossSite: false`. Refused: `Sec-Fetch-Site:
same-site` and `cross-site`, `Origin: null`, other ports, subdomains, `localhost.evil.test`. Only
  `application/json` (not `jsonp`, `json5`, forms or `text/plain`). Bodies are counted as they arrive. Snapshots are
  verified before parsing, with canonical tags; the snapshot and listen-token signatures are domain-separated
  (`push.` prefix) and the keys are HKDF-derived per purpose (`snapshot`, `session`, `form`, `upload`), so no token
  of one kind is accepted as another. Component id, identity and build id are inside the signed payload, so a
  snapshot cannot be moved to another component, session or deploy. Prototype names, non-identifier names and
  names that are not own properties of the action table are refused; arguments must be an array of exactly the
  declared length and match each schema.
- **Origin check.** Host comparison ignores the scheme on purpose (a TLS-terminating proxy makes the request URL
  `http:`), as 0102 decided; every browser that would send a cross-scheme `Origin` also sends `Sec-Fetch-Site`.
- **Sessions and accounts.** Cookies are `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` and `__Host-` in
  production (session, remember-me, OAuth). Sign-in always issues a new session id; password change and reset bump
  `authVersion` and drop remember tokens; reset, verify, magic-link and code tokens are 256-bit (codes: six digits,
  five tries), stored hashed, single use, expiry checked on use; reset and code requests answer before looking the
  account up. Links in emails use `site.url`, required in production, never the `Host` header. Remember-me rotates
  and treats a reused secret as theft. `after*` hook redirects must be local paths.
- **OAuth.** `state`, PKCE (S256) and `nonce` in an encrypted, single-use, ten-minute cookie bound to the provider;
  `returnTo` must be a local path; `redirect_uri` comes from `redirectBase`; `iss` is checked (RFC 9207); ID tokens
  are checked for algorithm, key, issuer, audience, expiry and nonce; provider requests refuse redirects and time out.
- **Redirects.** `redirect()` refuses `//`, `/\`, control characters and non-http schemes; route-rule redirects keep
  `%5C` encoded and never produce `//`; the i18n root redirect is built from the locale list.
- **Static, asset and prerendered files.** Encoded and double-encoded `..`, `%5C`, NUL, `::$DATA`, trailing dots
  and spaces, `.env` and `%2eenv`, `CON`, `NUL`, `aux.txt`, drive and UNC paths all miss; the real path is checked
  for hidden names; precompressed variants must be regular files (not links) at least as new as the original. Asset
  names must be recorded hashes; resized copies only for recorded widths. SVG files get `CSP: sandbox`.
- **Uploads.** Size counted as bytes arrive, type sniffed from bytes (no SVG, HTML or XML), random storage keys,
  keys checked (`[\w.-]` parts, no `..`), disk paths checked to stay inside the directory, served with `nosniff`,
  a sandboxing CSP, `CORP: same-origin` and an RFC 6266 file name with controls and quotes replaced.
- **Images.** Open Graph images render only for hashes the server stored; resvg-wasm cannot read files or fetch.
- **Headers.** Hand-written `Set-Cookie` values other than finding 2 use fixed paths and fixed or hashed values;
  JSON in `<script>` escapes `<`, `>`, `&`; the browser runtime refuses `on*`, `srcdoc` and `style` attributes and
  applies the server's URL check to bound attributes and redirect targets.
- **Errors.** Production pages and action refusals show a generic message and an id, never the message or stack.
  Elysia's own validation errors echo only the requester's own input.
- **DevTools** are only in `whippet dev`; their endpoints need a loopback address, a loopback `Host` (DNS
  rebinding), a same-origin `Origin` for writes and a per-run token toward the app process. **Metrics** need a
  bearer token, or a loopback address without forwarding headers.

## Open trade-offs, flagged for review

All four were settled on the safer side on 2026-12-31: [0816](0816-fetch-line-limits.md) (fetch limits),
[0817](0817-fetch-own-origin-and-cache-host.md) (own origin and page cache key),
[0818](0818-account-ids-never-reused.md) (account ids) and [0815](0815-blueprint-fields-required.md) (blueprint
`fields`). The notes below are kept as they were written.

- **No time or size limit on server-side `fetch` lines.** A slow or huge answer from a listed origin holds the
  render. Adding `AbortSignal.timeout` would change behaviour for slow APIs that work today; documented instead.
- **The page's own origin comes from `Host`.** A `fetch` line with an absolute URL equal to the request's `Host`
  is dispatched in process. With the page cache on (its key has no host), a request with `Host` set to a listed
  API's host could cache a page whose line hit the app itself. Needs a page cache, an absolute URL to a listed
  origin, and a proxy that passes any `Host`. Low; using `site.url` as the own origin when it is set would close it.
- **Account sessions name a user by id and `authVersion`.** A custom store that reuses ids after a delete (SQL
  integer keys without `AUTOINCREMENT`) would let a leftover session of a deleted account open the next account
  with that id. The built-in stores use UUIDs or a counter that never goes back. Info; worth a line in the custom
  store docs.
- **Blueprint `fields` default** (finding 3).
