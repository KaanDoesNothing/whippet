# 0200: Security review of milestones 1 to 5

**Status:** accepted, 2026-12-30. Part of item 9 of [after-milestone-9](../plans/after-milestone-9.md), started
early. This was a review by the same AI that wrote the code, not an independent audit.

## Method

Each security-relevant module was read as an attacker would: escaping (`src/server/escape.ts`, `attributes.ts`,
`url.ts`, `css.ts`, `entities.ts`, `json.ts`), keys and signatures (`keys.ts`), sessions (`src/session`), the
cross-site check (`origin.ts`), `redirect()`, `src/auth.ts`, static files (`src/router/static.ts`), Markdown
(`src/compiler/markdown`), style scoping (`src/compiler/style`) and the live endpoint as it stood
(`src/live/snapshot.ts`, `action.ts`, `bindings.ts`, `body.ts`). Every regular expression in `src/` with two or
more quantifiers was listed with oxc-parser and timed on adversarial input. Suspected problems were reproduced
before being fixed.

## Findings

| #   | Severity       | Where                              | Problem                                                                                                          | Outcome                                      |
| --- | -------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 1   | High (Windows) | `router/static.ts`                 | An 8.3 short name such as `/ENV~1` opened `public/.env`: the hidden-file rule checked the request, not the file. | Fixed, [0201](0201-hardening-fixes.md).      |
| 2   | Low            | `compiler/markdown/frontmatter.ts` | An `imports:` key was put into a `RegExp` with only `$` escaped, so a key like `(` threw out of the compiler.    | Fixed, 0201.                                 |
| 3   | Low            | `compiler/markdown/render.ts`      | The e-mail autolink pattern took quadratic time on `a@.....`.                                                    | Fixed, 0201.                                 |
| 4   | Low            | `server/url.ts`                    | SVG `to`, `from` and `values` (on `<animate>` and `<set>` with `attributeName="href"`) were not URL-checked.     | Fixed, 0201.                                 |
| 5   | Low            | `auth.ts`                          | `rateLimit`'s default key counted each IPv6 address on its own, so one /64 gave 2^64 fresh keys.                 | Fixed, 0201.                                 |
| 6   | Info           | `server/keys.ts`                   | A 43-character tag had 4 spellings for the same bytes. Harmless today, a trap for a replay cache.                | Fixed, 0201.                                 |
| 7   | Info           | `session/cookie.ts`                | Values far over any sealed size were decoded and tried with every key.                                           | Fixed, 0201.                                 |
| 8   | Info           | `server/json.ts`                   | Its TSDoc called the output safe in an HTML attribute; it contains `"`.                                          | Doc fixed; attribute escaping still applies. |
| 9   | Info           | plugin                             | No security headers.                                                                                             | Added, [0202](0202-security-headers.md).     |
| 10  | Info           | CI                                 | No dependency audit.                                                                                             | Added, [0203](0203-dependency-audit.md).     |

## Checked and found sound

- **Escaping:** text and attributes, spread names (whitespace, quotes, `<`, `>`, `/`, `=`, controls refused;
  `on*` and `srcdoc` refused after ASCII lower-casing, which is all a browser does), URL schemes after removing tab
  and line breaks and leading C0 and space, character references in literal text, `srcset` split more strictly
  than a browser does, `data:` limited to raster images, style values (braces, `<`, `>`, `\`, comments,
  `expression(`, `-moz-binding`, `behavior:`, `@import`, unsafe `url()`), and `</style` in style elements. A
  20,000-case fuzz of the URL check against the WHATWG URL parser found nothing accepted with an unsafe scheme.
- **JSON in script:** `<`, `>`, `&`, U+2028 and U+2029 are escaped, so `</script>` and `<!--` cannot appear.
- **Session cookies:** Elysia's parser survives malformed percent-escapes, JSON-looking values, duplicate names,
  quoted values and 3,000 cookies; anything that does not open counts as no session.
- **Cross-site check:** `Origin: null`, malformed origins, other ports, IPv6 literals and IDN (browsers send
  punycode, and `URL` normalises the request host the same way) behave as decision 0102 says.
- **`redirect()`:** `//`, `/\`, `\\`, tabs and line breaks, `https:\\`, other schemes and bare hosts are refused;
  encoded slashes stay a path. Absolute `http(s)` URLs to other hosts are allowed by design, so the docs now say
  to check a `?next=` value starts with `/`.
- **Rate-limit keys:** the default reads Bun's socket address, never `X-Forwarded-For`.
- **Prototype pollution:** YAML and JSON `__proto__` keys become own properties; frontmatter literals write them as
  computed keys; spreads use `Object.keys`; action names and binding paths refuse `Object.prototype` names. Bun's
  YAML parser refuses alias bombs ("Excessive aliasing").
- **Timing:** HMAC tags are compared by WebCrypto `verify`; `verifyPassword` checks unknown users against a dummy
  argon2id hash. The dummy is made on the first call, so the very first unknown-user check after a start is
  slower; that one request is not worth an argon2 hash at import.
- **Other regular expressions:** none of the rest is super-linear on the inputs tried.

## Left open

- `srcset` with a `data:` image is blocked, because commas are split before URLs; safe, but stricter than needed.
- `rateLimit` keeps one entry per key seen in a window; an attacker choosing keys (an e-mail key) can grow the map
  until the window ends.
- The browser runtime must apply the same URL check to bindings it updates in the page; noted for its milestone.

Seeded fuzz tests for each parser that reads attacker input are in `packages/whippet/test/security/fuzz.test.ts`;
the regression tests for the findings are in `hardening.test.ts`.
