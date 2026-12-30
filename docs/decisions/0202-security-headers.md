# 0202: Security headers by default

**Status:** accepted, 2026-12-30. Part of item 9 of [after-milestone-9](../plans/after-milestone-9.md).

The plugin adds these headers to every response of the app, from an `onRequest` hook that runs before the
cross-site check and static files, so refusals, files, error pages and 404s carry them too:

| Header                       | Default                           | Why                                                                                 |
| ---------------------------- | --------------------------------- | ----------------------------------------------------------------------------------- |
| `X-Content-Type-Options`     | `nosniff`                         | A file from `public/` is never guessed into a script or a page.                     |
| `Referrer-Policy`            | `strict-origin-when-cross-origin` | Other sites see the origin, never paths or query strings.                           |
| `X-Frame-Options`            | `SAMEORIGIN`                      | Clickjacking. `DENY` breaks apps that frame their own pages; `SAMEORIGIN` does not. |
| `Cross-Origin-Opener-Policy` | `same-origin`                     | Another site that opens the app in a window gets no handle on it.                   |

`whippet({ securityHeaders: { ... } })` changes or turns off each one with `false`; `securityHeaders: false` turns
them all off. Elysia adds `set.headers` only where a response does not already have the header, so a route that
sets its own `X-Frame-Options` keeps it. Logic lives in `src/server/headers.ts`; `elysia.ts` only installs it.

## Content Security Policy: opt-in

`contentSecurityPolicy: { directives, reportOnly? }` is typed by directive name and takes sources as written in the
header (`"'self'"` with its quotes). It is **off by default**, because no single policy works for every app yet:
the browser runtime evaluates expressions at runtime and needs `'unsafe-eval'` in `script-src` until the signals
runtime of milestone 9 replaces it, and development pages inline their component styles. Sources containing `;`,
`,`, whitespace or control characters throw at startup, so a value cannot inject a directive, a second policy or
a header. Without its own `frame-ancestors`, the policy gets the one matching `frameOptions` (`'self'` or
`'none'`), since browsers that support both obey `frame-ancestors`.

Nonces for inline scripts and styles are left for milestone 9, when the runtime no longer needs `'unsafe-eval'`
and a strict policy becomes worth recommending by default.

No `Strict-Transport-Security`: it is sticky for the whole domain and belongs to whoever terminates TLS. No
`Cross-Origin-Embedder-Policy` or `Cross-Origin-Resource-Policy`: they break ordinary cross-origin images and
embeds, and protect against attacks this framework has no special exposure to.
