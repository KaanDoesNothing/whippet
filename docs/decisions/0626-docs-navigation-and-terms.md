# 0626: Docs navigation in groups, one configuration reference, one term per concept

**Status:** accepted, 2026-12-31. Part of [0620](0620-public-api-audit.md).

## Navigation

The 75 guides were one sidebar section. They are now nine groups, in learning order, each a sidebar section:
**Basics** (routing to runtime config), **UI**, **Real-time**, **Data**, **Auth**, **Content**, **Background work**,
**Developer tools** and **Deploy**. URLs did not change: only the order and the section titles in `lib/site.ts`.
The header keeps one "Guides" link; a section's new `part` field names the header link it belongs to, so every
group marks "Guides" (`sectionOf` returns the part). Breadcrumbs and search results show the group's title.

## Configuration reference

`/reference/options` is titled "Configuration reference" and lists every key of `whippet.config.ts`: the plugin's
options (`ContextOptions`, `BaseOptions` and what they extend) and, new, the project keys of `ProjectOptions`
(`modules`, `extends`), all generated from the types and TSDoc at build time. The URL stays, so links keep working.
`/reference/context` is new (0625).

## Terms

One term per concept in the docs and in messages:

| Concept                                      | Term           | Not                                |
| -------------------------------------------- | -------------- | ---------------------------------- |
| A `.whip` file under `app/pages`             | page           | view, route component              |
| A component with `@server` state and actions | live component | server component, live view        |
| A function in `@server` a browser can call   | action         | server action, handler             |
| A `load` line                                | load           | loader (which means Bun's loader)  |
| A file under `app/api`                       | server route   | API route, endpoint, route handler |
| `app/middleware` files                       | middleware     | guard (which is the `guard` line)  |

"API route" was left in the modules guide and the mailer's TSDoc; both say "server route" now.

## Guide shape

The conventions ask for intro, checked example, "How it works", "Options", "Security" where relevant, "Limits". The
guides written since 0013 follow it. 27 older guides organise their sections by topic instead (for example
routing, layouts, sessions, styles, deploying, navigation). Rewriting their headings would mean moving most of
their text; that is left as a follow-up for the lead, listed here so none is forgotten: animations,
client-state, components, configuration, content-security-policy,
custom-auth-handlers (no "Options"), deploying, error-pages, existing-app, head-and-seo, images-and-assets,
internationalization, layouts, markdown, middleware, modals-and-toasts, navigation, oauth (no "How it works",
"Limits"), performance (no "How it works", "Limits"), prerendering, routing, server-routes, sessions, shared-stores,
state-and-loads, styles, tables (no "Options", "Limits").

## Real-time and models

The `@server` reference's `listen` row and the real-time guide's Topics section say that `listen` takes models
(`listen db.posts`, the topic `model:posts`) and link to the live queries guide, closing item 9 of 0609.

The guides were restructured in [0644](0644-runtime-messages-and-guide-shape.md).
