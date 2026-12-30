# 0122: What `whippet build` writes and how `whippet start` runs it

**Status:** accepted, 2026-12-30. Implements `whippet build` and `whippet start` from
[0004](0004-full-framework-scope.md).

## The problem

The framework core finds pages on disk (`scanPages` reads `app/pages`) and imports each one by its absolute path
when the app is created. That is what makes a fresh project and a drop-in app behave the same (0114), but a bundler
cannot follow an import whose path is only known at runtime. A production build that still compiled `.whip` files
at startup would need the compiler, `oxc-parser` and the sources in production, and would find compile errors only
when the server starts.

## Decision

`whippet build [--root <dir>]` writes `dist/` inside the project:

- **`server.js`**: one `Bun.build` bundle (`target: "bun"`, ESM, linked source map) of a generated entry,
  `.whippet/build/server.ts`. The entry imports every `.whip` file of the project (skipping `node_modules`, `dist`,
  `.whippet` and dot folders), `whippet.config.ts` (or `.js`) and `app/server.ts` **statically**, so the
  `whippetPlugin` from `whippet-lang/bun` compiles them at build time, and passes them to `serveBuilt()` by
  project path. `oxc-parser`, `typescript`, `prettier` and `prettier-plugin-whippet` stay external; nothing in the
  bundle loads them. A template with errors fails the build: every error is printed with its code frame and the
  command exits with 1. Everything is written to `.dist-build/` first (next to `dist/`, so source map paths stay
  right) and replaces `dist/` only when the build succeeded, so a broken build never replaces a good one.
- **`public/`**: a copy of the project's static files.
- **placeholders** at the project paths of the bundled files: `.whip` files keep their source, so the framework
  core finds the same pages; `.ts` files become a stub that throws if it is ever executed.

At startup, `serveBuilt()` registers a Bun plugin that claims exactly those paths in `onResolve`, into a namespace
of its own, and answers them with the bundled module (`loader: "object"`). Claiming at resolution matters: a
project like `examples/site` preloads the `.whip` loader from `bunfig.toml`, and Bun gives the first registered
`onLoad` the file, so a plain `onLoad` would let the preloaded loader compile the placeholders. Then the app is
built exactly as in development (`buildApp`: `loadConfig`, `createApp`, `app/server.ts`), with `dist/` as the
project root and `dev: false`. The framework core needs no build-specific code path.

`Bun.build` inlines `process.env.NODE_ENV` as `"production"` in the bundle; `serveBuilt()` also sets
`Bun.env.NODE_ENV` to `production` when it is unset or empty, so code reading `Bun.env` agrees.

`whippet start [--port <n>] [--root <dir>]` imports `dist/server.js` in its own process with `NODE_ENV=production`.
The bundle listens on `PORT` (default 3000; `--port` overrides it) and `HOST` (default `0.0.0.0`) and prints its
address. `bun dist/server.js` does the same without the CLI. Without a build, `start` says to run `whippet build`
and exits with 1.

**Prerendering** (milestone 4) goes after the bundle step in `runBuild`: start the built app with `createBuiltApp`,
request every static route and write the HTML under `dist/`. The bundle's default export is the running app, which
that step and tests can stop.

## Alternatives

- **Ask `createApp` for a module map** (`createApp(config, { modules })`): explicit, but it would give the router a
  second way to load pages for production only. The plugin keeps one path through the code.
- **Compile at startup** from copied sources: simplest, but ships the compiler and finds errors in production.
- **One file per page** (`dist/app/pages/index.js`) with the router importing `.js` in production: the router would
  need to know about builds, and `Bun.build` would duplicate shared chunks or need `splitting`.

## Gaps

- `.md` pages and collections (milestone 4) need the same treatment: add `.md` to `bundledFiles` once the loader
  compiles them.
- `packages/whippet/build.ts` (0024) bundles `src/cli.ts`, but `whippet dev` starts `src/cli/dev-child.ts` and
  `whippet build` imports `src/cli/serve-built.ts` by file path. A published `dist/` needs both as entry points
  with their paths adjusted; that belongs to the publishing decision.
