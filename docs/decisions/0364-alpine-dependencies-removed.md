# 0364: alpinejs and @alpinejs/morph are removed

**Status:** accepted, 2026-12-30. Milestone 9. Reverses the dependency part of [0190](0190-browser-runtime.md).

`whippet-lang` no longer depends on `alpinejs` or `@alpinejs/morph` (3.17.6). `src/client/alpine.ts` and
`alpine-types.d.ts` are deleted; `client.ts`, `component.ts` and `stores.ts` import `signals.ts` (0360) and
`morph.ts` (0361) directly, and the live update's `updating` hook moved into `component.ts`. The browser runtime has
no dependencies left. No dependency was added: the morph's unit tests run in the Chromium that the browser tests
already use (0361). `bun.lock` lost the two packages.
