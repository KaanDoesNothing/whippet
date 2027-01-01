---
title: Prerendering
description: "whippet build --prerender: which pages become HTML files, routes, crawling, and how start serves them."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

Prerendering writes pages as HTML files when the project builds. A content site can then be served by any static host, and a server that runs `whippet start` answers those pages from files without rendering them again.

::Snippet(file="framework/prerender.sh")

## How it works

### Which pages

1. Every page without route parameters: `index.whip`, `about.md`, `blog/index.whip`, but not `blog/[slug].whip`. A `.md` page with `prerender: false` is left out.
2. The paths `prerender.routes` lists, usually the pages with parameters. It can be a function, which runs inside the built app, so it can read a collection:

::Snippet(file="framework/content-config.ts")

3. Every page those pages link to, found by following their `<a href>` links within the site. Links to files (a path with an extension), other sites, query strings and fragments are not followed. `crawl: false` turns this off.

### What the build writes

::Snippet(file="framework/prerender-dist.txt")

Each page goes to `dist/public/<path>/index.html`, next to the copy of your `public/` folder, so `dist/public` is the whole site for a static host. A file that already exists there is never overwritten: the build fails and names it.

### Feeds and other files

A listed path with a file extension, such as `/feed.xml` or `/search.json`, is written as that file, whatever it answers: an RSS feed or a JSON index from an Elysia route in `app/server.ts`, or from a server route. It must answer `200`. `whippet start` and static hosts then serve it from `dist/public` like a file of `public/`, with the type its extension gives. Files are not pages: they stay out of the sitemap, and the crawl never follows links to them. `examples/magazine` writes its feeds and its search index this way; [feeds](/guides/feeds) shows how to make one with `feed()`.

The build runs the new server bundle in a separate process and requests every page from it, exactly as a browser without cookies would. A page answers in one of three ways:

- `200` with HTML: the page is written.
- Anything else for a page from step 1 or 2, such as a redirect to `/login` or a `404`: the build fails and says which page answered what. Exclude pages that need a signed-in visitor.
- Anything else for a crawled link: a warning that names the page with the link, which makes broken links visible. The build continues.

A failed build leaves the previous `dist/` as it was.

### Serving

`whippet start` answers a `GET` or `HEAD` request from `dist/public/<path>/index.html` when the file exists and the URL has no query string, before any route or `@route` load runs. It sends the file with the same [security headers](/concepts/security#security-headers), Content Security Policy and route rule `headers` as the rendered page, and a route rule redirect still applies. Every other request reaches the app, so forms, sessions and pages that were not prerendered work as before. A static host serves the same files from `dist/public`; pages that need the server then need `whippet start`.

## Options

- `whippet build --prerender` prerenders for one build.
- `prerender: true` in `whippet.config.ts` does it in every build, and `prerender: { routes, exclude, crawl }` does it with options. `prerender: false` turns it off unless the flag is given.
- Without either, a build still writes the `.md` pages whose frontmatter says `prerender: true`, and only those.

Paths in `prerender.exclude` are never written; a final `*` matches the rest of the path, as in `"/admin/*"`. With `i18n`, a pattern without a language prefix applies in every language, as in `site.sitemap.exclude`: `"/newsletter/*"` leaves out `/fr/newsletter/*` too, and `"/fr/*"` only the French pages.

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `prerender.routes` | paths, or a function that returns them | none | `["/blog/hello"]` |
| `prerender.exclude` | paths, a final `*` matching the rest | none | `["/admin/*"]` |
| `prerender.crawl` | boolean | `true` | `false` |

## Limits

::Callout(title="Prerendered pages are the same for everyone" tone="warning")
  A prerendered page was rendered once, for a visitor without a session. A layout that shows who is signed in shows the signed-out version on every prerendered page. Prerender pages whose content does not depend on the visitor, and exclude the rest.

- A file that already exists in `dist/public` is never overwritten: the build fails and names it.
- Links to files, other sites, query strings and fragments are not followed by the crawl.
