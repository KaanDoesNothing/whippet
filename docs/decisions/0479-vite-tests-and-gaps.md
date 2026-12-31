# 0479: Vite tests and gaps

**Status:** accepted, 2026-12-30. Item 7 of [0013](0013-nuxt-parity-scope.md) (Vite support).

## Tests

- `packages/whippet/test/vite/plugin.test.ts`: the hooks called directly (`config`, `resolveId`, `load`,
  `hotUpdate`), error mapping, the overlay page, the `vite` option, the dev tags and the dev page module.
- `packages/whippet/test/vite/server.test.ts`: a real Vite dev server in process: SSR through the module runner,
  client modules through the client environment, compile errors.
- `packages/whippet/test/vite/site-parity.test.ts`: `examples/site` built with `Bun.build` and with `vite build` serves
  the same HTML on every route ([0476](0476-vite-as-asset-pipeline.md)).
- `packages/whippet/test/vite/dev.test.ts`: `whippet dev` with `vite: true` on a copy of `examples/todo`.
- `examples/vite-app/test/vite-app.test.ts` (development and production over HTTP) and `vite-app.e2e.ts` (Chromium:
  the client component runs, and editing a template reloads the page with the new markup).

Copies of example projects are made inside `examples/vite-app`, whose `node_modules` resolves `whippet-lang` and
`elysia`, and removed afterwards.

## Gaps

- Live components, `@route` and sessions in a Vite app need the Elysia plugin.
- Templates reload instead of updating in place ([0473](0473-templates-reload-the-page.md)).
- In `whippet dev`, a strict CSP blocks Vite's socket, and the push and navigation scripts come from Bun.
- Image and font imports in a Vite app are Vite's, not Whippet asset values.
