# 0191: How the browser runtime is built and served

**Status:** accepted, 2026-12-30. Part of milestone 5, item 4.

## Decision

`src/client/index.ts` is bundled with `Bun.build` (`target: "browser"`, ESM, minified) into one file:
the runtime, Alpine and morph. `src/client/asset.ts` (server side, never part of that bundle) serves it at
`<path>/runtime/<16 hex of SHA-256>.js` with `Cache-Control: public, max-age=31536000, immutable` and
`X-Content-Type-Options: nosniff`, from an `onRequest` hook of the plugin. Any other name under `runtime/`, and
any method but `GET` and `HEAD`, falls through to the app.

- **From source** (development, tests, an app run without a build) the bundle is made in memory the first time a
  page needs it (about 15 ms) and kept for the life of the process. `whippet dev` starts a new process on every
  change (0120), so it is never stale. A failed bundle is retried on the next page.
- **`whippet build`** writes the bundle to `dist/<plugin root>/_whippet/runtime.js`, because the built server no
  longer has `src/client` next to it. A production server reads that file when it exists and bundles from source
  otherwise.
- **The endpoint** is not configured in the page: the runtime takes it from its own URL (`import.meta.url`
  without `/runtime/<hash>.js`), which is the plugin's `path`.

## Why

- Content-hashed URLs can be cached forever and change with every runtime change, like the stylesheets (0152).
- Serving from the plugin works whatever the project calls its static folder, as for stylesheets.
- Bundling at runtime from source keeps one code path for development and drop-in apps; a build step that every
  workspace command would need first was rejected.

## Not chosen

- **A Bun macro** that inlines the bundle at transpile time: Bun's transpiler cache would not notice a change in
  `src/client`, and macros that build are hard to debug.
- **Committing a built runtime file:** a generated file in the repository goes stale and hides diffs.
