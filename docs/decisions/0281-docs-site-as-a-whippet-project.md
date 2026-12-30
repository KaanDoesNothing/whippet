# 0281: The docs site is a Whippet project with Markdown content

**Status:** accepted, 2026-12-30. Completes item 7 of [milestone 4](../plans/milestone-4.md): "the docs site is rebuilt
as Markdown content and prerendered". Replaces the bespoke `build.ts` and `dev.ts` of
[0040](0040-docs-site-built-with-whippet.md). Keeps the design of [0085](0085-docs-design.md), the search of
[0086](0086-docs-search.md) and the checked samples of [0133](0133-framework-docs.md).

## Layout

```text
apps/docs/
  whippet.config.ts          markdown.highlight (Shiki), tailwind, site.url, prerender.routes
  app/styles.css             Tailwind input (decision 0154), was src/styles.css
  app/content/docs/**.md     every prose page: the `docs` collection
  app/pages/_layout.whip     the frame (head, banner, header, footer), from the `page` prop
  app/pages/[...slug].whip   renders a collection entry inside DocsPage
  app/pages/index.whip       home; also search.whip, errors/index.whip, errors/[code].whip, tooling/eslint/[rule].whip
  app/components/            the redesign's components, DocsPage (was DocsLayout), Sample, Output, Snippet, Message,
                             LintRules, GrammarScopes
  lib/                       nav and page list (site.ts), samples, highlighting, Markdown copies and search index
  src/samples/               unchanged: every sample, compiled, type-checked and rendered in the build
```

## Choices

- **A collection, not `.md` routes.** The milestone plan names content under a folder, and a collection gives the
  nav, the search index and "Edit this page" one list of entries with their frontmatter, file and headings, which
  `.md` routes do not. One catch-all page renders them: `load title` and `load description` reach the layout and
  `@whippetHead` ([0214](0214-head-and-seo.md)), and the page passes the entry's headings to "On this page". Titles
  and descriptions live only in frontmatter. `lib/site.ts` keeps the sidebar order and fails the build when a
  Markdown page is missing from it.
- **The docs frame is a component, not a layout.** A layout does not learn a `.whip` page's headings
  ([0161](0161-markdown-pages-and-page-prop.md)), so pages that need "On this page" render `DocsPage` themselves.
  The generated `.whip` pages give their headings explicit ids and list them.
- **Samples are components called from Markdown:** `::Sample(name="reference/if")`, `::Output(name=...)`,
  `::Snippet(file=...)` and `::Message(name=...)`, imported in frontmatter `imports:`
  ([0141](0141-components-in-markdown.md)). They read `lib/sample-data.ts`, which checks every sample once per
  process. An error sample must report its code, a fixed one nothing; every other sample must compile, type-check
  and render; and every diagnostic code must have an error page. A disagreement throws, the page fails to
  prerender, and the build fails. The checking code (Shiki, the compiler, `whippet check`) is imported from the
  sources at runtime (`importFromDocs`), not bundled into `dist/server.js`.
- **Build:** `bun run docs:build` is `bun lib/client.ts && whippet build --static && bun lib/finish.ts`. `--static`
  ([0302](0302-static-build.md)) prerenders every page into `dist/public` with its stylesheet. `prerender.routes`
  lists every page, so a failure is an error and not a crawl warning. Then `lib/finish.ts` checks every same-site
  link and `#fragment`. It writes the Markdown copy of every page ("View as Markdown"), `llms.txt` and `search.json`
  from the built HTML, and precompresses them ([0254](0254-precompressed-build-output.md)). `docs:a11y` serves
  `dist/public`, and its 360 px check now also runs with wider glyphs, so an overflow that only another system's
  fonts cause (Linux CI) fails on every machine.
- **Dev:** `bun run docs:dev` is `bun lib/client.ts && whippet dev --port 4321`.
- **Secret:** the site signs nothing, but the plugin needs a secret. The config uses `WHIPPET_SECRET` or a random
  one per process, so no key is in the repository.
- **`site.url`:** the site has no public address yet. Canonical links, Open Graph URLs and `sitemap.xml` use
  `WHIPPET_DOCS_URL`, which defaults to `http://localhost:4321`. Set it when the site is deployed.
- **Formatting:** `apps/docs/app/content/` is in `.prettierignore`, as the lead decision in 0141 says.
- **Dependencies:** `@tailwindcss/postcss` and `postcss` replace `@tailwindcss/cli`. They are the optional peers of
  the `tailwind` option ([0154](0154-tailwind-integration.md)) and were already root dev dependencies.

## What changed for readers

The URLs, the design, search, "View as Markdown", `llms.txt` and the edit links (which now point at the `.md` or
`.whip` source) all stay. Markdown headings now get GitHub-style anchors ([0142](0142-heading-ids.md)), so the anchor
of a heading with punctuation may differ from before: the heading "A static site" is `#a-static-site`.
`finish.ts` fails the build on any link to an anchor that does not exist.
