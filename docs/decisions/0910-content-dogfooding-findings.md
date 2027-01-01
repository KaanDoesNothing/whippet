# 0910: What building the magazine found

**Status:** findings 1 to 4 and 6 to 9 done (records 0920 to 0926, each with a "Done" note below); finding 5, a
syntax proposal, stays open for the user, 2027-01-01. The plan of [0026](0026-dogfooding-a-content-site.md):
`examples/magazine`, an invented bilingual magazine (English and French) built from the docs site and the public API
only, reading Whippet's source only when the docs did not say how, reported like the tracker's
[0870](0870-dogfooding-findings.md). This record lists the bugs fixed (each with its own record and test), the small
frictions fixed in place, and the bigger ones left for a decision, with a severity and a proposal. Nothing here
changes template syntax; syntax ideas are proposals only.

Severity: **high** breaks a real site or its security, **medium** costs an app author real time or a workaround,
**low** is a papercut.

## Bugs fixed

| Record                                               | Severity | What happened                                                                                                                                                                                                               |
| ---------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [0913](0913-refused-posts-skip-prerendered-pages.md) | high     | A form page that was prerendered (any page without parameters) never showed its messages after a refused post under `whippet start` or on Vercel: the file was served instead of the page. Only visible in production.      |
| [0911](0911-prerender-route-files.md)                | medium   | Feeds and a search index could not be prerendered: listing `/feed.xml` in `prerender.routes` failed the build ("not a 200 HTML page"). Now a listed path with an extension is written as that file.                         |
| [0912](0912-collections-after-load-config.md)        | medium   | `content()` in a script or unit test that loaded the config skipped the schema (no validation, dates as strings) while its type promised decoded data; `siteUrl()` there answered localhost. `loadConfig` now records both. |
| [0914](0914-test-app-like-dev.md)                    | medium   | `createTestApp` dropped the modules' plugins and hooks (it copied the config) and never applied `app/server.ts`, so the magazine's feed routes were 404 in tests and 200 in `whippet dev`.                                  |
| [0915](0915-static-404-page-path.md)                 | low      | The static build's `404.html` had `page.path` `/__whippet.not-found`, so the language switcher on every 404 page linked to `/fr/__whippet.not-found`.                                                                       |
| (starter only)                                       | low      | The `content` starter's layout wrote `meta(name="description")` next to `@whippetHead`, which writes it too: two descriptions on every page. The layout's tag is gone; the starter's test counts them.                      |

## Fixed in place (docs and messages)

- The Markdown guide says scripts and tests call `loadConfig(root)` before `content()`; the head guide says the same
  for `siteUrl()`.
- The prerendering guide has a "Feeds and other files" section; the forms guide says a prerendered form page works.
- The text reference says a text line next to an element line gets no space, and how to write one (`{" "}`). The
  example site's empty `|` lines between its navigation links produce nothing, which is how the magazine found out.
- The Open Graph guide says text uses only the glyphs of the listed fonts and draws a box for the rest, silently.
  `examples/site`'s Inter subset is ASCII only, so its German about page's preview shows a box for "Ü"; its comment
  now says so (the font is kept: Whippet's tests read it). The magazine uses a Latin-1 subset of DejaVu Sans.

## Open findings

### 1. `--static` refuses a content site with one form (high)

`whippet build --static` refuses any project with `app/api`, `app/server.ts` or middleware, before building, even
when every page can be prerendered and the server parts are a contact form and two GET routes. A magazine, a blog
with a newsletter, a docs site with feedback: each must give up `--static` or restructure. The magazine moved its
server routes and feed routes into a module (`server/module.ts`), leaves the module out when `MAGAZINE_STATIC=1`,
shows an email address instead of the forms in that edition, and writes the feeds and search index with a script
after the build (`scripts/static-files.ts`), as the docs site does with `lib/finish.ts`. The check is also
inconsistent: routes and plugins a module adds are not refused, because it only reads paths under `app/`.

**Proposal:** `--static` treats server routes and `app/server.ts` like the Vercel preset treats jobs: a warning per
file ("answers only on a server; the static site will not have it"), and their GET paths listed in
`prerender.routes` are written as files (0911). Live components keep failing the build, since they would render
broken controls. Either way, the check should see module contributions. The user decides whether refusal (0302)
stays the default.

**Done ([0920](0920-static-without-server.md)):** the report lists every server part, the module-added ones
included, with what the static site loses; refusing stays the default, and `whippet build --static
--without-server` builds anyway, writing listed GET paths such as the feeds as files. Live components still fail.
The magazine's server parts are back in `app/api` and `app/server.ts`, and its module, `MAGAZINE_STATIC` and
`scripts/static-files.ts` are gone; `app/edition.ts` reads the now documented `WHIPPET_STATIC`.

### 2. No feeds (medium)

Nothing in the docs mentions RSS or Atom. The magazine writes both by hand (`app/feeds.ts`): XML escaping, RFC 822 and
RFC 3339 dates, absolute links, `atom:link rel="self"`, one feed per language. A collection already has every field a
feed needs.

**Proposal:** `feed(entries, { format: "rss" | "atom", title, link, map })` in `whippet-lang/content`, returning the
XML, plus a "Feeds" section in the Markdown guide showing it in a route listed in `prerender.routes`. Full content in a
feed would also need a documented way to render an entry's component to a string outside a page.

**Done ([0921](0921-feeds.md)):** `feed(items, { format, title, path, item, ... })` and `renderEntry(entry)` in
`whippet-lang/content`, a Feeds guide, and the magazine's `app/feeds.ts` now calls `feed()` instead of writing XML.

### 3. Translated content has no pattern (medium)

The i18n guide covers messages, not content. The magazine keeps one folder per language in each collection
(`articles/en/kiln.md`, `articles/fr/kiln.md`), splits the locale off `entry.slug` itself, and keeps file names equal
across languages so that `localePath(page.path, code)` finds the translation. A `.md` page under `app/pages` cannot be
translated at all: it is served with the same text under `/` and `/fr/`, so the About page is a `.whip` page that
loads a `pages` collection.

**Proposal:** a collection option `i18n: true`: files in `<collection>/<locale>/`, `content("articles")` answers the
entries of the request's language (falling back to the default language's), with `slug` without the locale and
`entry.locale`; `.md` pages may have language variants (`about.fr.md`).

**Done ([0922](0922-translated-content.md)):** collections take `i18n: true` (without the fallback: a French
listing lists French entries), `content(name, locale)` reads another language, entries have `locale` and `locales`,
and `about.fr.md` translates `about.md`. The guide has a "Translated content" section. The magazine's collections
use it, its About page is `about.md` + `about.fr.md`, and its `pages` collection and slug splitting are gone.

### 4. Alternates assume every page exists in every language (medium)

`page.alternates`, the `hreflang` links, the sitemap and the switcher list every locale for every page. A story
published only in English would send French readers and search engines to a 404. There is no way for a page to say
which languages it has.

**Proposal:** a `@route` load named `locales` (like `title`), the languages this page exists in; alternates, the
sitemap and `locales()` in the layout follow it.

**Done ([0922](0922-translated-content.md)):** the `locales` load, or a Markdown page's variants, set
`page.locales`; alternates and `hreflang` follow it, the page is a 404 in other languages, and the prerendered build
skips those and leaves them out of its sitemap. `locales()` stays the site's list; the switcher reads `page.locales`.
The magazine has a story in English only to prove it.

### 5. Browser code: no derived values, no translations (medium)

The search island filters the index twice per keystroke unless it loops over a one-item list, because a `@let` of
client state is WHIP3015 and there is no derived value in `@client`. `t()` cannot run in browser code, so the page
translates the three plural forms of "N stories match" on the server and passes them as props, with `#` replaced in
the browser; a language with more plural forms would need more props.

**Proposal (syntax, for the user):** `derived name = expr` lines in `@client`. **Proposal (API):** `t` in browser
code for keys written as literals, compiled with the messages of those keys for the page's language.

### 6. Preview images draw boxes for missing glyphs, silently (medium)

See "Fixed in place". The first French preview image showed "NO GLYPH" boxes for every "à"; nothing warned in dev or
in the build.

**Proposal:** the renderer checks each text against the fonts' character maps and logs a warning (in `whippet dev`
and the build) naming the characters and the page; replace the example site's font with a Latin-1 subset.

**Done ([0923](0923-open-graph-missing-glyphs.md)):** the warning, once per image, in dev and in the build's
prerender pass. Later fonts in `og.fonts` are the fallbacks (resvg already uses them); the guide says so, and
`examples/site` now lists the Latin-1 DejaVu subset after its ASCII Inter subset, so its German preview has its "Ü".

### 7. Open Graph details for articles (low)

`og:type` is always `website`, `og:locale` is written as `fr` rather than `fr_FR`, and there is no
`article:published_time` or `article:author`. A layout cannot replace them, because `@whippetHead` writes its own.

**Proposal:** `load og` (or the frontmatter) may carry `type`, `publishedTime` and `author`, written as `og:type` and
`article:*` tags; `og:locale` as the Open Graph format.

**Done ([0924](0924-open-graph-articles-and-locales.md)):** as proposed, plus `modifiedTime` and `tags`;
`og:locale` is `fr_FR`, the region from the tag or its likely one. The magazine's articles are `og:type` `article`
with their date, author and translated tags.

### 8. A theme toggle costs the whole browser runtime (low)

The toggle is a `@client` component with the `colorMode` store, so every page downloads the runtime (30 kB, 11 kB
gzipped) and a client module: about two thirds of each page's weight (see Numbers). The color mode script that
runs before paint already knows how to switch.

**Proposal:** a `data-color-toggle` attribute on a plain button, handled by the 600-byte color mode script, for pages
that need nothing else in the browser.

**Done ([0925](0925-color-toggle-without-runtime.md)):** as proposed; the script is now 1,000 bytes (606 gzipped)
and keeps `aria-pressed` right. The magazine's toggle is a plain button: a page without the search island went from
about 15.5 kB to 4.1 kB gzipped (home page, static build), and from 45 kB to 12 kB uncompressed in Chromium.

### 9. Smaller papercuts (low)

- `prerender.exclude` patterns are not localized, while `site.sitemap.exclude` patterns are: `"/newsletter/*"` does
  not exclude `/fr/newsletter/*`, so the magazine lists both.
- `--static` writes one `404.html`, in the default language; a French visitor on a missing `/fr/...` address gets the
  English page. Hosts that support per-folder 404 pages could use `fr/404.html`.
- `createTestApp` sets a test secret only when the environment has none, but the config reads the secret when it is
  first imported: a test file that loaded the config earlier in the same run leaves an empty secret. The magazine
  sets `WHIPPET_SECRET` before loading the config.
- A production build keeps refused form values in a `Secure` cookie; Safari's engine (Playwright's WebKit on Windows)
  keeps it but never sends it over plain `http://127.0.0.1`, so trying `whippet start` locally in Safari shows no
  form messages. Deployments use HTTPS; the forms guide could say so.
- The collection option `pattern` is listed in the Markdown guide without saying what it matches.
- Image `sizes` must be worked out by hand from the layout; a comment next to each call was the only way to keep
  them in step with the CSS grid.

**Done ([0926](0926-content-papercuts.md)):** `prerender.exclude` patterns apply in every language, `--static`
writes a `404.html` per language prefix, `createTestApp` gives a config with an empty secret the test secret, and
the guides document `pattern` and the Safari `Secure` cookie. The magazine lists one exclude pattern and no longer
sets the secret before loading its config. Image `sizes` stays as it is.

## Numbers

Page weight of the full edition as Chromium downloads it from `whippet start` (HTML, CSS and JS, uncompressed):
35 to 49 kB per page, `/search` the heaviest (its island adds 8.6 kB). In the static build, gzipped: about 16 kB per
page, of which the runtime is 11.1 kB, the stylesheet 1.5 kB, the HTML 1.1 to 2.6 kB and the color mode script
0.3 kB. Budgets in the tests: 24 kB gzipped, 64 kB uncompressed. No script but the color mode script is
render-blocking; every image has its size; axe finds nothing on 13 pages in both themes in Chromium, Firefox and
WebKit.
