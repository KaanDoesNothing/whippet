# The Fernwick Review

A bilingual magazine (English and French) built with [Whippet](https://github.com/KaanDoesNothing/whippet), as an
app author would build it from the docs, to find what is missing or awkward in Whippet's content half (decisions
[0026](../../docs/decisions/0026-dogfooding-a-content-site.md) and
[0910](../../docs/decisions/0910-content-dogfooding-findings.md)). **Whippet is an experiment, built out of
curiosity to see what AI can do: not published, not stable, not for production.** The town, its writers, the people
in the stories and every place are invented; the photos are abstract landscapes drawn by `scripts/placeholders.ts`,
and the preview font is a subset of the freely licensed DejaVu Sans (`app/og/FONT-LICENSE.md`).

What it uses:

- **Markdown collections** (`app/content.ts`, `app/magazine.ts`): articles and authors with `i18n: true`, one file
  per language in `app/content/<collection>/<locale>/`, the same file name in both, so a story has the same address
  in every language. One story is in English only: its French address is a 404, and nothing links to it in French
  (decision 0922). The About page is `about.md` with its French text in `about.fr.md`. Frontmatter is checked by a schema (tags are a fixed list); reading time, pages of four, tags and
  related stories come from the collection.
- **Two languages** with `i18n`: `/articles/kiln` and `/fr/articles/kiln`, catalogs in `app/locales`, canonical and
  `hreflang` links, a sitemap with alternates, dates and plurals per language.
- **Responsive images** (`app/photos.ts`, `ArticleCard.whip`): imported photos with `image()`, `sizes` for the grid and
  the hero, width and height so nothing moves, one eager image per page.
- **Feeds and search**: RSS and Atom per language and a JSON search index (`app/feeds.ts`), answered by Elysia routes
  and written as files by the prerendered build (decision 0911). `/search` filters the index in the browser
  (`Search.whip`, an island), folding accents.
- **Open Graph images** from `app/og/Cover.whip`.
- **Forms without JavaScript**: the contact form sends mail to the editors from a job; the newsletter stores a pending
  address and emails a confirmation link (double opt-in, `app/newsletter.ts`). Emails stay in the dev mailer
  (DevTools, Emails) until `WHIPPET_EMAIL_TRANSPORT` is set.
- **Dark mode** (`colorMode`, `ThemeToggle.whip`, a plain button) that follows the system without JavaScript, **404 and 500 pages** in
  both languages.
- **Three builds**: prerendered and served by `whippet start`; `--static`; and the Vercel preset (not deployed).

## Run it

```bash
bun install                    # at the repository root
cd examples/magazine
bun run dev                    # http://localhost:3000, WHIPPET_SECRET from .env (see .env.example)
bun run build && bun run start # every page prerendered, the rest served by the built server
bun run build:static           # the static edition in dist/public: no forms, every page and feed a file
bun run build:vercel           # .vercel/output, not deployed
```

The form posts are server routes in `app/api`, and the feed routes are added by `app/server.ts`. The static edition
is `whippet build --static --without-server` (decision 0920): the build lists the parts it leaves out, still
writes the feeds and the search index as files because `prerender.routes` lists them, and the contact and
newsletter pages show an email address instead of a form while `WHIPPET_STATIC` is set (`app/edition.ts`).

## Checks

```bash
bun test examples/magazine/test                         # content, pages, forms, mail, static and Vercel builds
bun test ./examples/magazine/test/magazine.e2e.ts       # Chromium; WHIPPET_E2E_BROWSER=firefox or webkit
bunx whippet check examples/magazine && bunx tsc --noEmit -p examples/magazine
```

- **Page weight**: each page's HTML, CSS and JS, gzipped, under 24 kB in the static build, and under 8 kB for every
  page but search (`static.test.ts`); under 64 kB uncompressed as the browser downloads it from the built server
  (`magazine.e2e.ts`). Measured on 2027-01-01: 7 to 13 kB uncompressed per page (3 to 4.5 kB gzipped), 47 kB for
  search, which loads the browser runtime for its island. The theme toggle is a plain `data-color-toggle` button
  that the color mode script runs (decision 0925); before, it loaded the runtime on every page (40 to 49 kB).
- **No render-blocking script** but the 1 kB color mode script, which must run before the first paint.
- **Images** have a width and a height, and keep their box before they load.
- **axe** finds nothing on 13 pages in light and dark mode, in both languages.
- **Without JavaScript** pages, pagination, the language switcher and both forms work; search says it needs
  JavaScript.
- **Links**: every link, image, stylesheet and script of every page of the static build points at a file of the
  build, and every link on the main pages of the built server answers 200.
