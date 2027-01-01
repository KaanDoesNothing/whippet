# 0915: The static 404 page renders for `/`

**Status:** accepted, 2027-01-01. Found by the magazine (0910). Builds on [0302](0302-static-build.md).

`whippet build --static` writes `404.html` by requesting `/__whippet.not-found`, a path no page can have. Layouts
receive that path as `page.path`, so the magazine's language switcher, built as `localePath(page.path, "fr")`
like the example site's and the i18n guide's, linked every 404 page to `/fr/__whippet.not-found`: a broken link on
the one page a lost visitor sees. The file is served at every missing address, so no single path is right; the home
page's is the least surprising, and the switcher then leads to the home page in the other language.

The not-found page rendered for that probe now gets `page.path` `/`. A 404 rendered by a server keeps the path that
was asked for, as before. Test: `packages/whippet/test/deploy/static.test.ts`.
