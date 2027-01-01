# 0922: Translated content, and pages that exist in some languages only

**Status:** accepted, 2027-01-01. Findings 3 and 4 of [0910](0910-content-dogfooding-findings.md); the user left
the calls to Claude. Extends [0291](0291-locale-routing-and-detection.md), [0294](0294-page-locale-and-head.md),
[0295](0295-sitemap-alternates.md) and [0296](0296-prerender-per-locale.md). No template syntax changes.

## Problem

The i18n guide covered messages, not content. The magazine split the locale off every collection slug by hand, and
could not translate a `.md` page at all: `about.md` was served with the same text under `/` and `/fr/`, so its About
page was a `.whip` page reading a `pages` collection. Worse, `page.alternates`, the `hreflang` links, the sitemap and
the switcher listed every language for every page, so a story published only in English sent French readers and
search engines to a 404, and a prerendered build, which tries every listed path in every language, failed on it.

## Decision

- **Markdown pages: a language suffix, `about.fr.md`.** Least surprising of the two usual layouts: it keeps the
  translation next to the page it translates (as Hugo does), and a folder per language under `app/pages` is already
  refused because its URLs would collide with the generated ones (0291). The file without a suffix is the default
  language's, as is one with the default language's suffix; two files for one language stop the server. Only
  suffixes that are locales of the site count, so `v1.2.md` stays a page.
- **A page with a language file exists only in its languages.** `about.md` + `about.fr.md` exist in English and
  French, `imprint.en.md` alone in English. A page without such files keeps today's behaviour: every language, the
  same text. The router (`scanPages` with the site's locales) merges the variants into one entry with
  `variants: { en, fr }`; the localized route renders the request's file.
- **Collections: `i18n: true`, one folder per language.** `articles/en/kiln.md`, `articles/fr/kiln.md`, the same
  file name in each. Each folder is read as a collection of its own (slugs, sorting and validation per language);
  `content("articles")` answers the request's language, or the default one outside a request, and
  `content("articles", "fr")` another. Entries get `locale` and `locales` (the languages with the same slug), and
  `slug` without the folder. A file outside the language folders is an error. There is **no fallback** to the
  default language: a French listing that silently showed English stories under French addresses would be the
  surprise; a site that wants it reads the default language itself.
- **`page.locales`, and a `locales` load.** `PageInfo.locales` lists the languages a page exists in: a `@route`
  load named `locales` (a list of codes; codes that are not locales of the site are ignored), else a Markdown page's
  variants, else every locale. A load name with a meaning, like `title` and `description` (0214), so no syntax.
  `page.alternates` and the `hreflang` links keep only those languages, `x-default` only when the default language
  is one of them. The page is a 404 in the others, thrown after its loads, so a page can look its entry up in any
  language and pass `entry.locales`. The ESLint rule `whippet/no-unused-state` does not report a page's `locales`
  load, as it does not report `title`.
- **The build skips such a 404.** A 404 for a language a page lacks carries `x-whippet-missing-locale: 1` when the
  request is the prerender pass's (never for visitors); the pass counts it as skipped, not as an error, and prints
  `skipped N pages missing in their language`. Any other 404 of a listed path still fails the build. The sitemap of a
  prerendered build is written from the pages written, so it is right; the running server's sitemap leaves out the
  missing languages of Markdown pages with variants.
- **The switcher** is the layout's: the guide and the magazine link a language the page lacks to that language's
  home page, reading `page.locales`. `locales()` stays the site's list.

## Limits

- The running server's `/sitemap.xml` still lists every `prerender.routes` path in every language: it would have to
  render each page to run its `locales` load. The prerendered build's sitemap is right.
- `.whip` pages have no language files; they translate with `t()` and limit themselves with a `locales` load.
- A frontmatter `slug` in an `i18n` collection is per language, like the file name.

Tests: `packages/whippet/test/i18n/plugin.test.ts` ("pages that exist in some languages only"),
`test/content/content.test.ts` ("collections with i18n"), `test/site/units.test.ts` (the plan of a page's variants,
a skipped page); `examples/magazine` has an English-only story, `about.md` + `about.fr.md`, and checks the switcher,
the 404 and the static build's files and sitemap.
