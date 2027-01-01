# 0926: Content papercuts: localized exclude, a 404 per language, the test secret

**Status:** accepted, 2027-01-01. Finding 9 of [0910](0910-content-dogfooding-findings.md); the user left the calls
to Claude. Extends [0296](0296-prerender-per-locale.md), [0302](0302-static-build.md) and
[0915](0915-static-404-page-path.md).

## Decision

- **`prerender.exclude` is localized like `site.sitemap.exclude` (0295).** A pattern without a language prefix
  applies in every language: `"/newsletter/*"` also leaves out `/fr/newsletter/*`; a pattern with one (`"/fr/*"`)
  only that language. The plan carries the expanded list, so the crawl skips the same paths. Before, the two lists
  meant different things, and the magazine listed both `"/newsletter/*"` and `"/fr/newsletter/*"`.
- **`whippet build --static` writes a `404.html` per language prefix**: `404.html` in the default language and
  `fr/404.html` in French (every locale under the `prefix` strategy), each rendered as that language's home page
  so its language switcher links somewhere real (0915's rule, per language). Hosts that answer a missing path with
  the nearest `404.html` up its folders, such as Cloudflare Pages, then answer French visitors in French; hosts
  that read only the root file are unchanged. The build prints `wrote 404.html, fr/404.html`.
- **`createTestApp` gives an empty secret the test secret.** A config that reads `WHIPPET_SECRET` is evaluated
  once per run; if an earlier test imported it before the variable was set, its `secret` stays `""`, and
  `createTestApp`, which set the variable too late, started an app without one. It now overrides an empty secret
  with the test secret (or the variable, once set). A secret the config does set is never touched.
- **Docs only:** the Markdown guide says what a collection's `pattern` matches (a glob relative to the collection,
  or to each language folder), with examples; the forms guide says why Safari shows no form messages from a local
  `whippet start` over plain HTTP.

## Not done

- Image `sizes` worked out by hand from the layout: a helper would need to know the CSS grid, which Whippet does
  not; left as the finding describes.

Tests: `packages/whippet/test/site/units.test.ts` ("exclude patterns apply in every locale ..."),
`test/deploy/static.test.ts` ("writes a 404.html per language ..."), `test/test-utils/test-utils.test.ts` ("gives a
config whose secret was read empty the test secret"); the magazine's `test/static.test.ts` and its content test,
which no longer sets the secret first.
