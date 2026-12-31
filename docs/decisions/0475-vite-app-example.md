# 0475: The Vite app example

**Status:** accepted, 2026-12-30. Item 7 of [0013](0013-nuxt-parity-scope.md) (Vite support).

## Decision

`examples/vite-app` is a Vite project with a vanilla TypeScript browser entry (`src/main.ts`: its own CSS and
`virtual:whippet/client`), a server entry (`src/entry-server.ts`) that renders `.whip` pages with `render()`, and an
Elysia server (`server.ts`):

- **Development:** a `node:http` server with Vite in middleware mode in front (Vite's HMR socket on the same server),
  and the Elysia app behind it through a small Node-to-fetch adapter. The entry is loaded through the SSR
  environment's module runner on every request.
- **Production:** `vite build` for the browser into `dist/client`, `vite build --ssr` into `dist/server`. Elysia
  serves only the hashed files under `/assets/` and renders with the built entry.

`server.ts` exports `start({ production, port })`, so the tests start both modes in process. The example has its own
`vite` dev dependency and a `tsconfig.json` with the `vite/client` types.
