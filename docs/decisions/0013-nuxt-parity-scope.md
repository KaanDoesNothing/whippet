# 0013: Nuxt parity, including real-time push and file uploads

**Status:** accepted, 2026-12-30. The user asked for Whippet to be a full replacement for Nuxt and approved the
whole list below ("All of them").

## Scope change

The brief's "Not in version 1" list excludes WebSocket or SSE push and file uploads. Both are now in scope, as
opt-in features. Live components nested in live components, client-side routing (beyond decision 0011's
progressive navigation) and non-Bun runtimes stay out.

## What is added

1. **Server engine:** per-route rules (prerender, cache with stale-while-revalidate, timed regeneration,
   redirects, headers, CORS), a storage layer with drivers (memory, file system, SQLite, Redis), `cached()` for
   loads and API handlers, typed runtime config from the environment, and scheduled tasks.
2. **Real-time:** live components that the server can update (Server-Sent Events by default, WebSockets where
   needed) and a WebSocket route helper.
3. **Extending projects:** `defineModule()` with hooks into config, routes, build and head; layers that let one
   project extend another.
4. **Developer experience:** an in-browser DevTools panel in development, testing helpers, and opt-in
   auto-imports (explicit imports stay the default, so the compiler stays pure and errors stay precise).
5. **Built-in extras:** self-hosted fonts, an icon component inlining SVG at build time, color mode without a
   flash, generated Open Graph images, `robots.txt`.
6. **Data and forms:** progressive form validation, file uploads with size and type limits, and a SQLite helper
   with migrations.

Each piece gets its own decision records, tests, docs and a passing `bun run check`, as before. Nothing is
published or deployed without asking.

## Additions (same day)

7. **Vite support:** a first-party `whippet-lang/vite` plugin so `.whip` and `.md` files work in Vite projects
   (Vite's dev server and SSR, with Vite handling browser assets and hot updates), and an option for a Whippet
   project to use Vite as its asset pipeline instead of `Bun.build`. Whippet still runs on Bun; Vite runs under
   `bun --bun vite`. This is a second build path, so it must produce the same HTML and pass the same tests.
8. **Consistency:** `docs/conventions.md` sets the naming, configuration, error and docs rules every feature
   follows, and a final review pass aligns existing code and docs with it.

Built in two waves: server engine, real-time, modules and layers, DevTools and testing, forms and data first;
then the built-in extras (fonts, icons, color mode, Open Graph images, robots), Vite support and the
consistency review.
