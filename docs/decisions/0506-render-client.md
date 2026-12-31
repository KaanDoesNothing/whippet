# 0506: `render: "client"` is a route rule, with `ssr: false` as its alias

**Status:** accepted, 2026-12-30. Item 2 of [0014](0014-static-spa-and-client-fetch.md). **Changes**
[0410](0410-route-rule-patterns.md), which refused `ssr`.

## Decision

`routeRules: { "/dashboard/**": { render: "client" } }` renders matching pages as shells: layout, head, static
markup, and every `fetch` line `pending`, with no fetch on the server ([0503](0503-server-fetch-and-payload.md)).
`render: "server"` turns it off for a narrower pattern. `ssr: false` is accepted as Nuxt's name for
`render: "client"` (and `ssr: true` for `"server"`); a rule that sets both must agree, otherwise startup stops with
``whippet: routeRules["/x"]: `ssr` and `render` disagree.``

## Only a route rule

The brief asked to decide between a `@route` line, frontmatter, and route rules. Route rules alone:

- they already decide per path how a page is answered (cache, prerender), and they cover `.whip` and `.md` pages,
  layers and modules in one place;
- a `@route` line would be new template syntax for something that is not about the template's content, and `.md`
  frontmatter would be a second spelling with no second real use: Markdown pages have no `fetch` lines of their own;
- `whippet build --static --spa` makes every page a shell anyway ([0508](0508-spa-build.md)).

## Limits

The rule only changes what `fetch` lines do. `@route` loads still run, so a shell can still read data on the server
when the author wants it; a client-only page should load its data with `fetch` lines.
