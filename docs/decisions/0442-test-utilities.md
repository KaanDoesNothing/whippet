# 0442: `whippet-lang/test`

**Status:** accepted, 2026-12-30. Item 4 of [0013](0013-nuxt-parity-scope.md). Ideas from `@nuxt/test-utils`
(render one component, run the app, fetch as a user); the shape follows Whippet's conventions (plain verbs,
`whippet-lang/<area>` entry point, `docs/conventions.md`).

## API

- `renderComponent(Component, props, { context, session, children, slots, page, secret })` calls the component's
  real `render` with a context like the plugin's: the given fields, a `session` (fixed data, or signed out) and the
  live configuration, so live components render and sign their snapshot (with `WHIPPET_SECRET`, else a fixed test
  secret). `page: true` renders through `renderPage`, with `@whippetHead`.
- The result is `QueryableHtml`: `html`, `find`, `get`, `has`, `text` and `attr` with CSS selectors. It is built on
  Bun's `HTMLRewriter`, so there is no DOM dependency (none was added); text and attribute values come back with
  character references decoded.
- `createTestApp({ root, config, origin })` loads the config like `whippet dev`, merges overrides and calls
  `createApp(…, { dev: true })`. `handle(request)` is the bare app; `fetch(path)` and `page(path)` act as one
  visitor: a cookie jar (`cookies`) sends and stores cookies, honours `Max-Age=0` and past `Expires`, and unsafe
  methods get the app's `Origin`, as a browser's would, so the cross-site check passes.
- `signIn(app, session)` and `signOut(app)` write the session through the app's own store, so the cookie is the
  real one (encrypted cookie or a server store alike). A test app has one extra route for it,
  `POST /__whippet/test/session`, added by `createTestApp` only.

## Rejected

- Forging session cookies in the helper: it would duplicate the session formats and miss custom stores.
- A DOM library (happy-dom, linkedom) for the query API: a new dependency for what `HTMLRewriter` already does.
