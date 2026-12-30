# 0305: The Dockerfile comes from `whippet init docker`

**Status:** accepted, 2026-12-30. Item 7 of [after milestone 9](../plans/after-milestone-9.md).

## Decision

`whippet init docker [--force] [--root <dir>]` writes a `Dockerfile` and a `.dockerignore` into a project and
refuses to replace existing ones without `--force`. Chosen over a file in `create-whippet`'s templates because it
works for every project, including ones created earlier and drop-in apps, and keeps one source for the file. The
text lives in `src/cli/docker.ts`, so the bundled CLI needs no file next to it.

The Dockerfile:

- `# syntax=docker/dockerfile:1`, and `ARG BUN_VERSION=<the Bun running init>`: both stages use
  `oven/bun:${BUN_VERSION}`, pinned to an exact version.
- **Build stage:** `COPY package.json bun.lock`, `bun install --frozen-lockfile`, `COPY . .`,
  `bun x whippet build`. A build that prerenders starts the app and needs `WHIPPET_SECRET`; it comes from a
  BuildKit secret (`RUN --mount=type=secret,id=WHIPPET_SECRET,env=WHIPPET_SECRET,required=false`), which never
  lands in a layer: `docker build --secret id=WHIPPET_SECRET,env=WHIPPET_SECRET .`.
- **Run stage:** `oven/bun:${BUN_VERSION}-slim`, `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=3000`, only
  `COPY --from=build --chown=bun:bun /app/dist ./dist`, `USER bun` (the non-root user of the official images),
  `EXPOSE 3000`, a `HEALTHCHECK` that runs `bun -e "fetch(.../_whippet/health)"` (the slim image has no curl; it
  needs `health: true`, 0303), and `CMD ["bun", "dist/server.js"]`, which stops gracefully on SIGTERM (0304).
  `WHIPPET_SECRET` comes from the container's environment.
- `.dockerignore`: `node_modules`, `dist`, `.dist-build`, `.whippet`, `.git`, `.env`, `.env.*`, databases.

`bun dist/server.js` rather than the executable of 0300: the image already has Bun, so the executable would add
160 MB for nothing.

## Testing without Docker

Docker is not a dependency of the tests. They parse the generated Dockerfile with a small linter (known
instructions, continuation lines, exact `oven/bun` pins, only `dist/` copied into the final stage, `USER` before
`CMD`, exec-form JSON for `CMD` and `HEALTHCHECK`, no secret in `ENV` or `ARG`), and run the final stage's commands
locally: a build copied alone into a folder outside the repository serves pages with the stage's `ENV` and `CMD`,
and the `HEALTHCHECK` command exits with 0.

## Gaps

- No image was built or run here; the `oven/bun` tags, the `bun` user and the BuildKit secret syntax follow their
  documentation but are not tested.
- A project inside a monorepo needs its own `COPY` lines for the workspace; the file is a starting point.
