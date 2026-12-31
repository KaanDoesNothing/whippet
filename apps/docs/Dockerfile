# Docs site image for Coolify or any Docker host. Build from the repository root, because the docs build uses the
# workspace packages:  docker build -f apps/docs/Dockerfile --build-arg WHIPPET_DOCS_URL=https://docs.example.com .
# Stage 1 builds the static site with Bun; stage 2 serves dist/public with Caddy (decision 0490).

FROM oven/bun:1.5.0 AS build
WORKDIR /repo
COPY . .
RUN bun install --frozen-lockfile
# Canonical links, Open Graph URLs and sitemap.xml use the public address, so it is known at build time.
ARG WHIPPET_DOCS_URL=http://localhost:4321
ENV WHIPPET_DOCS_URL=$WHIPPET_DOCS_URL
RUN bun run docs:build

FROM caddy:2.8.4-alpine
COPY apps/docs/Caddyfile apps/docs/docs.caddy /etc/caddy/
COPY --from=build /repo/apps/docs/dist/public /srv
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1
