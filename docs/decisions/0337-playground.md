# 0337: The playground compiles on a server and previews in a sandboxed frame

**Status:** accepted, 2026-12-30

The brief: "Playground: edit a template and see its HTML, syntax tree and generated code".

## Options

- **(b) Compile in the browser.** `oxc-parser`'s `browser` entry needs `@oxc-parser/binding-wasm32-wasip1` (not
  installed, a new dependency) and a WASI runtime (`@napi-rs/wasm-runtime`); the `.wasm` alone is about 2 MB. The
  compiler also reaches Bun APIs (`Bun.escapeHTML`, `Bun.CryptoHasher`) and Node modules through the style and
  Markdown code. Rejected: two new dependencies and a large download for a page, and a second build of the
  compiler to keep working.
- **(a) A small Whippet app that compiles on its server.** Chosen.

## Decision

- `apps/playground` is a Whippet app (a workspace package, run with `bun run playground` on port 4322). It is
  never deployed.
- The page is one live component: `state source: t.String({ maxLength: 8000 })`, bound to a text area, with
  `on:input.debounce.400ms={compile()}`; `load result = playgroundCompile(source)`. Tabs for HTML, syntax tree,
  generated code and browser code are `@client` state. Compiler messages show with their code frames.
- **The template is never executed on the server.** Its expressions are arbitrary code. `playgroundCompile` only
  compiles and parses. For the HTML, the generated module is transpiled to JavaScript, stored in memory (at most 200,
  keyed by hash) and served to an `iframe` with `sandbox="allow-scripts"`. Its page sends
  `Content-Security-Policy: sandbox allow-scripts; default-src 'none'; script-src <origin> 'sha256-…'; ...` and
  `frame-ancestors <origin>`, so the frame has an opaque origin even if opened on its own: the code runs in the
  visitor's own browser and cannot read the playground's page or cookies. A small inline boot script (allowed by
  its hash) imports the module, renders it with no props and shows the HTML as text and rendered.
- The frame imports the runtime from `/api/preview/runtime`: `whippet-lang/runtime` bundled for browsers with two
  shims, `node:async_hooks` (one render at a time) and `Bun.escapeHTML` (same output, character for character).
  Templates with imports, `@server` or `@route` are not previewed, with a sentence saying why.
- **Limits.** 8000 characters (schema; a longer template is refused with 422 and the last result stays),
  `live.maxBody` of 64 KB, and `live.rateLimit` with a token bucket per client IP (40 requests, 2 per second,
  `app/rate-limit.ts`). The app has a strict policy: `script-src 'self'`, `frame-src 'self'`.
- Tests: `test/compile.test.ts` and `test/rate-limit.test.ts` (unit), `test/playground.e2e.ts` (Chromium: default
  render, typing updates all views, errors, the frame cannot reach the parent, the size limit, a burst gets 429,
  axe). The e2e test is part of `bun run e2e`; `whippet check` and `tsc` run on it in `bun run typecheck`.
- The docs page `/playground` explains how to run it and shows the same views for a sample, produced at build time.

## Consequences

- `bun.lock` gained the workspace package. No new dependency.
- A visitor's template can still loop forever in their own frame; that only affects their own tab.
