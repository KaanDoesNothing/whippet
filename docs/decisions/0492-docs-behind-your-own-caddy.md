# 0492: Serving the docs behind your own Caddy

**Status:** accepted, 2026-12-31. The user asked to point their own Caddy instance at the docs. Nothing is deployed by
this change.

## Decision

Two ways, both documented in the README:

1. **Reverse proxy to the container.** `apps/docs/compose.yaml` builds and runs the docs image (0490) and publishes
   it on `127.0.0.1:8080` only, so it is reachable through the proxy and not directly from outside. The port is
   `WHIPPET_DOCS_PORT` and the public address is `WHIPPET_DOCS_URL`, a build argument as before. The user's Caddy
   needs only `reverse_proxy 127.0.0.1:8080`: the container keeps setting the headers, serving the precompressed
   copies and answering 404s, and the outer Caddy passes compressed responses through as they are.
2. **Serve the files directly.** The image's file serving moved from `apps/docs/Caddyfile` into
   `apps/docs/docs.caddy`, which takes the folder to serve as its argument (`{args[0]}`). The image's Caddyfile
   imports it with `/srv`; a user's site block imports it with the path to `apps/docs/dist/public`. One file, so the
   two setups cannot drift apart.

The image's own Caddyfile keeps `/healthz` and port 80, so Coolify (0490) works as before.

## Checked

With Docker and `caddy:2.8.4-alpine` standing in for the user's Caddy:

- **Proxy:** pages, `search.json` and `sitemap.xml` answer 200; a missing path gets the docs' 404 page with status
  404; Brotli is served; the security headers and both cache policies come through; the sitemap uses
  `WHIPPET_DOCS_URL`.
- **Direct:** the same pages, the 404 and the headers, with no warnings in Caddy's log.
