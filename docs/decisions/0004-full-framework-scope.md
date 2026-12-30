# 0004: Whippet becomes a full framework, with native Markdown

**Status:** proposed, 2026-12-30. Needs review before work on it starts. Milestone 1 is unaffected.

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
need to be live. A page may still contain live components. *Open question: could `@props` with `t` schemas
cover this instead of adding a section?*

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

| | Build | Done when |
|---|---|---|
| 1 | *(unchanged)* compiler core, static output, escaping, Bun loader, Elysia `render` | Login.whip renders; escaping and fuzz tests pass |
| 2 | *(unchanged)* `whippet check`, typed props, ESLint parser and first rules, formatter, highlighting | as in the brief |
| **3** | **Framework core:** config, file routes, nested layouts, `@route`, `notFound`, `public/`, `whippet dev/build/start`, drop-in mounting, sessions and auth helpers ([0006](0006-sessions-and-auth.md)) | An existing Elysia app and a fresh project both serve the same pages, with tests |
| **4** | **Markdown and styles:** `.md` pages and imports, frontmatter schemas, `@markdown`, `::Component`, collections, prerendering, Tailwind, SCSS/Less/PostCSS and `@style` ([0005](0005-styles-and-preprocessors.md)) | The docs site is rebuilt as Markdown content and prerendered |
| 5–8 | The brief's milestones 3–6: live server state, client state, the admin example, then the remaining tooling and `create-whippet` with the templates above | as in the brief |
| 9 | The brief's milestone 7: a signals runtime replacing Alpine | as in the brief |

Each milestone still ends with a review stop.

## Questions for review

1. Is a new `@route` section acceptable, or should page data reuse `@props` and `load`?
2. Is `::Component(attrs)` the right syntax for components inside Markdown?
3. Should the framework milestones (3–4) come before live components as proposed, or after them?
4. Should `whippet.config.ts` replace the plugin options, or should both stay, with the config passed to the plugin?
