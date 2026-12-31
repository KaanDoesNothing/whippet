# 0817: The page's own origin is `site.url`'s; the page cache keys on the host without it

**Status:** accepted, 2026-12-31. Settles the second open trade-off of [0795](0795-request-surface-audit.md).
Amends [0503](0503-server-fetch-and-payload.md), [0507](0507-fetch-origins-and-credentials.md) and the page cache
of [0413](0413-page-cache.md).

## Problem

A server-side `fetch` line takes the page's own origin from the request URL, that is from the `Host` header the
client writes. A line whose absolute URL equals that origin is dispatched in process. With the page cache on (its
key had no host), a request with `Host` set to a listed API's host could make such a line hit the app itself and
cache the result for every visitor. It needs a page cache, an absolute URL to a listed origin and a proxy that
passes any `Host`; low, but `site.url` closes it.

## Decision

- When the config sets `site.url`, its origin is the page's own origin for `fetch` lines: same-origin lines and
  relative URLs (also those that miss `apiBase`) resolve against it and are answered in process. The `Host` header
  no longer decides which lines stay in the process.
- Outside production the request's origin counts as the own origin too, so a line written against
  `http://localhost:3000` keeps working in `whippet dev` while `site.url` names the production host. Neither origin
  is a valid redirect target over the network (0796).
- Without `site.url`, the request's origin stays the own origin (nothing else names it), and the page cache adds
  the request's host to its key, so a forged `Host` can only fill an entry for that host. That costs one entry per
  host a page is reached under; an attacker could already add entries with query strings, and the cache's limits
  apply to both. With `site.url` set the host is left out of the key: pages no longer depend on it.

Production apps with accounts already need `site.url`; the docs now recommend it for any app with the page cache.

Tests: `packages/whippet/test/fetch/server.test.ts`, "the page's own origin is site.url's (0817)";
`packages/whippet/test/engine/rules.test.ts`, "answerCached keys on the host when asked".
