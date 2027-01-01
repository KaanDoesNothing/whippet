# 0868: Browser tests without JavaScript wait for `domcontentloaded`

**Status:** accepted, 2027-01-01. Follows [0845](0845-firefox-and-webkit.md). Concerns the e2e suites only: no
syntax, runtime or server change, no new dependency.

## Problem

CI failed the accounts test "an account without JavaScript > goes from sign-up to signing out everywhere" once in
WebKit on Linux: after signing in with "remember me", `page.waitForURL(".../users/me")` timed out after 30 s, with
Playwright logging `domcontentloaded` and `networkidle` but never `load`. The rerun passed. Locally (Windows) the
same test failed 2 of 8 runs at the next step, `page.goto("/users/me")`, also waiting for `load`.

The sign-in itself worked every time. Logging every request and, on a timeout, the page's own state showed:

- the form post answered `303` to `/users/me`, the page was there and rendered, and every request had finished;
- 8 s later the document was still `readyState: "interactive"`, with `loadEventStart` 0 in its navigation timing:
  WebKit had never fired `load`;
- the last response each time was a `304` for the site's font, which the layout preloads
  (`<link rel="preload" as="font" crossorigin>`) and its stylesheet uses in `@font-face`. In development assets are
  served `no-cache` (0371), so from the second page of a context on, the browser revalidates the font.

A page without Whippet, served by a plain `Bun.serve`, reproduces it: a preloaded font revalidated with a `304`,
navigated 40 times in one Playwright WebKit context, never fires `load` on about 60% of the navigations (24 of 40).
Each ingredient is needed:

| Variant (40 navigations each)                      | `load` never fired |
| -------------------------------------------------- | -----------------: |
| JavaScript off, font preloaded, `no-cache` (`304`) |                 24 |
| the same with no script on the page at all         |                 24 |
| JavaScript on                                      |                  0 |
| no preload                                         |                  0 |
| font `no-store` (a `200` every time)               |                  0 |
| font `immutable` (no request after the first)      |                  0 |
| font answered 30 ms later                          |                  0 |

So it is WebKit's, with JavaScript off, when a preloaded font's revalidation lands at the wrong moment. Chromium and
Firefox are not affected. In the accounts suite the timing lines up only now and then, hence a flake.

## Decision

`packages/whippet/test/e2e-browser.ts` gains `loadState(javaScript)`: `load` with JavaScript, `domcontentloaded`
without. The accounts and forms suites of `examples/site`, the ones that navigate several times in a context without
JavaScript on a site with a preloaded font, pass it as `waitUntil` to `goto` and `waitForURL` on such pages.

This checks as much as before. Without JavaScript nothing changes a page after it is parsed, so what the tests read
(the URL, the header, a notice, form values) is final at `domcontentloaded`; Playwright's actions still wait for
their elements. Pages with JavaScript keep waiting for `load`.

The accounts suite in WebKit, before: 5 of 68 runs failed on Windows and 1 of 100 in the Linux CI image
(`mcr.microsoft.com/playwright` 1.66.1). After: 0 of 40 on Windows, with a type check and lint running alongside,
and 0 of 40 in the Linux image; 5 runs each in Chromium and Firefox, and the forms suite 3 times in each browser,
all pass.

## Rejected

- **Serving development assets `immutable` or `no-store`.** Either avoids the `304` and the stall. But 0371 has
  development revalidate because the file behind a recorded name can change while the server runs, and `no-store`
  gives up caching for every developer to work around an engine bug in a mode no visitor uses. Production already
  serves hashed assets `immutable`, which does not stall.
- **Dropping the font preload.** It costs every visitor a later font to avoid a stall only WebKit without JavaScript
  shows, in development.
- **Longer timeouts or retries.** The event never comes; waiting longer only makes the failure slower.

## Consequences

A Safari visitor with JavaScript off could see the same thing where an app preloads a font it serves `no-cache`
itself (from `public/`, say): the page works, but the loading indicator may not stop. The built-in font pipeline
(0461) does not do that in production. A new e2e suite that browses several pages without JavaScript on such a site
should use `loadState` too.
