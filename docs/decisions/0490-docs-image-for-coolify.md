# 0490: A Docker image for the docs site, for Coolify

**Status:** accepted, 2026-12-30. The user asked for support to deploy the docs to Coolify. Nothing is deployed
by this change; the user sets up the Coolify application.

## Decision

`apps/docs/Dockerfile` builds the static docs (`bun run docs:build`, which runs `whippet build --static`) in an
`oven/bun:1.5.0` stage and serves `apps/docs/dist/public` from a `caddy:2.8.4-alpine` stage, configured by
`apps/docs/Caddyfile`. The build context is the repository root, because the docs use the workspace packages.

- **Why Caddy:** the site is plain files with `.br`, `.zst` and `.gz` copies written by the build; Caddy's
  `file_server { precompressed }` serves them directly, and the final image holds no Bun, no source and no
  `node_modules`.
- **Public address:** canonical links, Open Graph URLs and `sitemap.xml` need the site's URL at build time, so it
  is the `WHIPPET_DOCS_URL` build argument.
- **Headers:** the same security headers as the framework's defaults (0202), immutable caching for hashed files
  under `/_whippet/`, revalidation for pages, the site's own `404.html`, and `/healthz` for health checks.
- **TLS:** Coolify's proxy terminates TLS, so the container listens on plain HTTP port 80.

Tested locally: the image builds from `main`, every page, `search.json` and `sitemap.xml` answer, Brotli is
served, a missing page gets the 404 page, and Docker reports the container healthy.
