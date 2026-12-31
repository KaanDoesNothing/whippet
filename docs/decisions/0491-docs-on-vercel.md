# 0491: Deploying the docs to Vercel

**Status:** accepted, 2026-12-31. The user asked for support for pushing the docs to Vercel. Nothing is deployed by
this change; the user creates and connects the Vercel project.

## Decision

The docs are a static site (`bun run docs:build` writes `apps/docs/dist/public`), so Vercel serves the files with
no functions. `apps/docs/vercel.json` configures the project, whose **Root Directory** is `apps/docs`:

- **Framework preset:** none (`"framework": null`).
- **Bun 1.5.0, pinned:** install and build run `bunx bun@1.5.0`, because the docs build needs Bun 1.5 APIs, and Vercel's
  build container has its own Bun release with no setting to pin it for the build (Vercel's `bunVersion` only picks
  the Bun that runs functions). Both commands `cd ../..`, because the docs use the workspace packages; Vercel lets
  a build read files outside the Root Directory by default.
- **No precompressed copies:** `apps/docs/lib/vercel.ts` deletes the `.br`, `.zst` and `.gz` files the build
  writes for Caddy (0490). Vercel compresses responses itself, and the copies would be extra files to upload,
  reachable at their own URLs. That leaves about 600 files.
- **Headers:** the same as the Caddy image: `nosniff`, `strict-origin-when-cross-origin`, `SAMEORIGIN`,
  `Cross-Origin-Opener-Policy: same-origin`, revalidated pages, and immutable caching for hashed files under
  `/_whippet/`.
- **URLs:** `cleanUrls` and `trailingSlash: false` give `/guides/routing` without `.html` or a trailing slash, the
  same paths as the other hosts.
- **Public address:** `WHIPPET_DOCS_URL` when set, otherwise `https://` plus `VERCEL_PROJECT_PRODUCTION_URL`, which
  Vercel sets in every build, previews included. Canonical links and the sitemap therefore always name the
  production site, never a preview.
- **Skipped builds:** `ignoreCommand` skips a build when the last commit changed nothing under `apps/docs`,
  `packages`, `bun.lock` or the root `package.json`. When the commit has no parent in Vercel's shallow clone, git
  exits with an error, which Vercel treats as "build".

Two ways to deploy, both documented in the README:

1. **Git integration (recommended):** import the repository in Vercel and set Root Directory to `apps/docs`; Vercel
   builds every push, with previews for pull requests.
2. **From CI:** `.github/workflows/docs-vercel.yml`, run by hand only, builds with `vercel build` and uploads with
   `vercel deploy --prebuilt`, using the `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` secrets. The Vercel
   CLI is pinned to 69.2.0.

## Checked, and not checked

Run locally exactly as Vercel runs them, with `VERCEL_PROJECT_PRODUCTION_URL` set: the install and build commands
pass, the sitemap and canonical links use that domain, every precompressed copy is removed and `404.html` is in
the output. Not checked, because nothing was deployed: that Vercel serves `404.html` for a missing path (Vercel's
static hosting does this, but the pages read did not say so) and the response headers on a real deployment. Check
both on the first deployment.
