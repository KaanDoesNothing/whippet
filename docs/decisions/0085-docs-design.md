# 0085: Docs site design and navigation

**Status:** accepted, 2026-12-30

The docs had grown to about 75 pages under one flat sidebar, with a plain page layout and a home page that read
like any other page. The user asked for docs that look "more sorted, like a professional project", and for an
attractive home page. This record covers layout, navigation and visual identity. Search is decision 0086.

## Decision

- **One frame, two layouts.** `src/layouts/BaseLayout.whip` holds the head, skip link, experiment banner, header
  and footer. `DocsLayout.whip` adds three columns on wide screens: sidebar (from 1024 px), content (max 48rem,
  running text capped at 70ch in `styles.css`) and "On this page" (from 1280 px). The home page uses
  `BaseLayout` alone.
- **Header.** Sticky from 768 px; on phones it scrolls away so content keeps the screen. It holds an original
  mark (a "W" drawn as one stroke on a cobalt-to-teal tile, `components/Logo.whip`), an "Experiment" badge
  linking to `/about`, section links (Docs, Guides, Reference, Tooling, Errors) from 1024 px, search, a GitHub
  link and the theme toggle. The experiment banner stays above it on every page, and `docs:a11y` still checks
  its wording.
- **Navigation data.** `lib/nav.ts` defines `NavSection` (with an optional `header` label), `NavItem` and
  `NavGroup`, and `pageLinks()`, which gives each page its section, breadcrumb parents and previous and next
  pages in reading order. `lib/site.ts` keeps the order: Start, Guides, Concepts, Reference, Tooling, Errors,
  Project. ESLint rule pages are nested under the ESLint page, and error pages under the error index, grouped by
  range (`lib/error-ranges.ts`, shared with the error index page).
- **Sidebar.** Every section and every nested list is a `<details>`, so it works without scripts. Sections
  start open; nested lists start open only when they hold the current page. The current page gets
  `aria-current="page"` and an accent rail. On narrow screens the whole list sits behind one "Menu" disclosure
  above the content (it replaces the old "Pages" toggle). From 1024 px, `::details-content` keeps it open.
  The sidebar scrolls on its own there, so it has `tabindex="0"`: axe treats the contents of a closed
  `<details>` as hidden, even when CSS shows them.
- **Headings and table of contents.** Pages keep writing plain `h2 Setup`. The build renders each page twice:
  `lib/toc.ts` collects `h2` and `h3` inside `<main>`, then gives them slug ids (keeping any id a page sets) on
  the second render, which receives `page.toc`. A small script marks the current heading in "On this page".
  The TOC is hidden below 1280 px and on pages with fewer than two headings.
- **Page footer.** Breadcrumbs above the title; "Edit this page on GitHub", "View as Markdown" and previous and
  next cards below the content. Edit links point at `https://github.com/KaanDoesNothing/whippet/edit/main/...`
  (`REPOSITORY_URL` in `lib/site.ts`; `WHIPPET_DOCS_EDIT_BASE` overrides it). Error pages link to
  `lib/errors.ts`, rule pages to the rule's source file. No "last updated" date: file times change on every
  checkout, and the build does not read git.
- **Visual identity.** System font stacks (no web font). Zinc neutrals, a cobalt `brand` scale defined in
  `@theme`, and teal as a second accent. Amber is used only for the experiment notice and warnings. Prose is
  styled by element under `.doc`: heading scale, a summary paragraph after the title, list markers, link
  underlines, inline code, rounded tables. Callouts (`note`, `tip`, `warning`, `danger`) share one shape with
  an icon and a title, so meaning never rests on color. Code blocks have a top strip with the language label
  (from `data-lang`, or `data-title` when given) and the copy button. Dark mode uses the same tokens, with its
  own values in `styles.css`.
- **Home page.** A hero with the mark, "Lean templates. Live by default.", a short subhead, calls to action for
  Getting started and the reference, and the experiment notice in the first screen. Then a template next to the
  HTML the compiler rendered at build time, plus the same sample rendered live in the page
  (`src/samples/home/Team.whip`, checked like every sample), a feature grid with original icons
  (`components/Icon.whip`), a "how it fits" strip (Bun, Elysia, TypeScript as text, no third-party logos), a
  milestone bar (1 to 3 built, 4 in progress, striped so state is not shown by color alone, with a text list)
  and links into each section. The page needs no script.

## Consequences

- `docs:a11y` now counts the sidebar's group toggles and the header's section links as navigation stops, and
  calls the toggle "Menu".
- Rendering every page twice adds well under a second to the build.
- `PageProps` gained `links`, `toc` and `errorRanges`, and `editUrl` is always a string.
- Pages written in Markdown later (milestone 4) get heading ids from the Markdown compiler (decision 0142).
  `addHeadingIds` keeps existing ids, so the two agree.
