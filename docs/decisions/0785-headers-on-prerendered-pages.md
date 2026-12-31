# 0785: Security headers on prerendered pages and static sites

**Status:** accepted, 2026-12-31. Found while building the Vercel preset (decision 0780, on its own branch);
amends [0165](0165-prerender-output-and-serving.md) and extends [0202](0202-security-headers.md) and
[0302](0302-static-build.md).

## The gap

`whippet start` answered prerendered pages from an `onRequest` hook on an Elysia app wrapped **around** the app, so
it ran before every hook of the plugin. A prerendered page therefore left with none of the headers of 0202 (no
`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Cross-Origin-Opener-Policy`), without the app's
Content Security Policy, without route rule `headers`, `X-Robots-Tag` or telemetry, and a route rule redirect for its
path was skipped. The same page with a query string, rendered by the app, had all of them.

Everything else the built server sends was checked on a built project (`test/site/prerender-headers.test.ts`) and
already carried the headers: public files (HTML included), extracted stylesheets and other assets (plus `sandbox` on
SVG, 0373), the health endpoint, 404 and error pages, and `304` revalidations. A `--static` folder has no server, so
it carried whatever the host adds, which is usually nothing.

## Decision

1. **The plugin serves prerendered pages.** `createBuiltApp` offers the folder (`offerPrerendered`) before it creates
   the app; a production `whippet()` plugin takes it (`claimPrerendered`) and answers prerendered pages in the slot of
   static files: after the security headers, route rules, health and cross-site checks, before `public/` files,
   maintenance mode and routing. Order relative to maintenance and routing is the same as before. A framework that
   does not use `whippet()` (decision 0122's `Framework`) takes no offer, and the old wrapper still serves the pages;
   such an app owns its headers. The offer is withdrawn once the app exists, even when it failed to start.
2. **Same policy as the rendered page.** The Content Security Policy is one static string per app (0202); there are
   no per-request nonces and Whippet emits no inline scripts (0363, 0741), so a prerendered page gets exactly the
   rendered page's policy and nothing was weakened. If nonces ever arrive, prerendered pages need build-time hashes
   or must stay nonce-free; that decision would have to cover them.
3. **Assets keep the full set.** Files get the same headers as pages, as 0202 chose. The page-only headers
   (`X-Frame-Options`, the policy) cost nothing on a stylesheet, and a subset would add a per-type table for no gain.
4. **`_headers` for static sites.** `whippet build --static` asks the app for a path no page has (the same probe as
   `404.html`) and writes the site-wide headers of the answer (the five of 0202 and `X-Robots-Tag`) to
   `dist/public/_headers` as one `/*` block. Netlify and Cloudflare Pages read that file; other hosts ignore it and
   serve it as a public file, which reveals nothing the headers do not. Taken from a response rather than the config,
   so it is exactly what `whippet start` sends, `fetch` origins in `connect-src` included. A `_headers` from
   `public/` is kept as it is.

## Limits

- `_headers` holds no route rule `headers` and no `sandbox` for SVG files. Both hosts join the values of a header
  that several blocks match with a comma, which for a policy means two policies; per-path blocks would need care per
  host that this file does not attempt. The static guide says so.
- Other hosts (GitHub Pages, S3, nginx, Caddy) need the headers in their own config; the guide lists them.
- Only `whippet start` and the executable were tested; no real Netlify or Cloudflare deployment was made.
