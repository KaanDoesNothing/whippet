# 0004: Whippet becomes a full framework, with native Markdown

**Status:** accepted, 2026-12-30. The user asked for this scope and left the open questions to Claude (see
"Decisions" at the end). Milestone 1 is unaffected except that the parser reserves `@route` (WHIP9001).

## Request

The user wants Whippet to be a full framework, comparable in scope to Nuxt: usable as a new project or dropped into
an existing one, with native Markdown support.

## What changes compared with the brief

The brief describes a template language plus an Elysia `render()` helper. A framework adds the things an app
otherwise writes by hand: routing, layouts, content, a dev server, a build, and project starters.
The brief's "Not in version 1" list still holds: no client-side routing, no offline support, no other runtimes.
All routing is server-side.

## Proposal

### Two ways to adopt it

1. **New project:** `bun create whippet my-app` picks a template (minimal, content site, app). The project runs
   with `whippet dev`, `whippet build` and `whippet start`. Elysia stays underneath, and `server.ts` is optional.
2. **Existing Elysia app:** `app.use(whippet({ secret, pages: "./app/pages" }))` mounts file routes next to the
   app's own routes, or the app uses only `render()` as the brief already describes. Nothing else changes.

### Project layout (all optional)

```text
whippet.config.ts        typed config: defineConfig({ secret, context, markdown, tailwind, ... })
app/
  pages/                 file routes: index.whip -> /, users/[id].whip -> /users/:id, [...rest].whip
  pages/**/_layout.whip  nested layouts, wrapping every page below them through @children
  components/            imported explicitly; no auto-imports (keeps the compiler pure and errors precise)
  content/               Markdown pages and collections
  server.ts              optional: extra Elysia routes, plugins, hooks
public/                  static files served as is
```

### Pages and data

A page is a `.whip` component. Route parameters and the query arrive as props, validated with a `t` schema:

```pug
@route
  params: t.Object({ id: t.Integer() })
  load user = findUser(params.id) ?? notFound()

h1 {user.name}
```

`@route` is a **new section** (between `@props` and `@server`). It runs once per request on the server, before
rendering, and may `redirect()` or `notFound()`. It is separate from `@server` because a page's data does not
need to be live. A page may still contain live components.

### Markdown, natively

Rendering uses Bun's built-in `Bun.markdown`, so it adds no dependency. Three entry points:

1. **`.md` files as pages and components.** YAML frontmatter is typed and validated against a schema from the
   config (title, layout, date, ...). `content/blog/hello.md` can be routed, or imported as a component.
2. **Markdown blocks in templates**, by analogy with the `p.` text block:

   ```pug
   section.intro
     @markdown
       # Hello {user.name}
       This is **Markdown**, with escaped interpolation.
   ```

3. **Components inside Markdown**, using a single-line `::Name(attrs)` directive that reuses Whippet's
   attribute syntax, so there is one syntax to learn instead of MDX's JSX.

Collections: `content("blog")` returns typed, sorted entries with frontmatter, slug and reading time, for
listing pages. Headings get ids and a table of contents. Code fences are highlighted at build time.

Security: Markdown inside templates is escaped like any other value. Raw HTML inside Markdown is off by default
and enabled per collection. Untrusted Markdown, such as user comments, must not enable it.

### Tooling and build

- `whippet dev`: Bun hot reload, an error overlay with the code frame, and a page reload on change.
- `whippet build`: compiles every `.whip` and `.md` file, bundles the server with `Bun.build`, and optionally
  **prerenders** static routes to HTML (`prerender: true` per page or in the config), so content sites can be
  deployed as plain files.
- Tailwind: an optional, first-party integration (`tailwind: true`) that scans `.whip` and `.md` files.

## Revised milestones

|       | Build                                                                                                                                                                                                             | Done when                                                                        |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1     | _(unchanged)_ compiler core, static output, escaping, Bun loader, Elysia `render`                                                                                                                                 | Login.whip renders; escaping and fuzz tests pass                                 |
| 2     | _(unchanged)_ `whippet check`, typed props, ESLint parser and first rules, formatter, highlighting                                                                                                                | as in the brief                                                                  |
| **3** | **Framework core:** config, file routes, nested layouts, `@route`, `notFound`, `public/`, `whippet dev/build/start`, drop-in mounting, sessions and auth helpers ([0006](0006-sessions-and-auth.md))              | An existing Elysia app and a fresh project both serve the same pages, with tests |
| **4** | **Markdown and styles:** `.md` pages and imports, frontmatter schemas, `@markdown`, `::Component`, collections, prerendering, Tailwind, SCSS/Less/PostCSS and `@style` ([0005](0005-styles-and-preprocessors.md)) | The docs site is rebuilt as Markdown content and prerendered                     |
| 5–8   | The brief's milestones 3–6: live server state, client state, the admin example, then the remaining tooling and `create-whippet` with the templates above                                                          | as in the brief                                                                  |
| 9     | The brief's milestone 7: a signals runtime replacing Alpine                                                                                                                                                       | as in the brief                                                                  |

Each milestone still ends with its acceptance checks. On 2026-12-30 the user asked for all milestones to be built without review stops; see [0008](0008-continuous-milestones.md).

## Decisions

1. **Keep `@route`.** Page data must not require `@server`, because `@server` makes a component live and ships
   the runtime. `@props` describes what a parent passes in; `@route` describes what a request passes in
   (params, query) plus per-request loads. Keeping them apart keeps components reusable and static pages
   JavaScript-free. Section order: `@import`, `@props`, `@route`, `@server`, `@client`, `@style`, markup.
   `@route` is only allowed in files under `pages/` (a compile error elsewhere).
2. **`::Name(attrs)` for components in Markdown.** A block form `::Name(attrs)` followed by indented
   Markdown passes that Markdown as the component's children. It reuses the attribute syntax, and a line
   starting with `::` is not valid Markdown, so it cannot clash with existing content.
3. **Framework core before live components**, as in the revised table. Routing, layouts and sessions are what
   every app needs first. Live components then build on sessions (identity) and on the key derivation from 0006.
4. **Both.** `whippet.config.ts` exports `defineConfig({...})`, and that object is exactly the plugin's options,
   so `whippet dev` reads the file and a drop-in app passes the same object to `app.use(whippet(config))`.
   One schema, one set of docs.
