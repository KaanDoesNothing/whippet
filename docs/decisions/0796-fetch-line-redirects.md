# 0796: Server-side `fetch` lines follow redirects only to allowed origins

**Status:** accepted, 2026-12-31. Finding 1 of [0795](0795-request-surface-audit.md). Amends
[0507](0507-fetch-origins-and-credentials.md).

## Problem

A `fetch` line rendered on the server checks its URL against the allowed origins (the page's own, the `apiBase`
origin, `fetch.origins`), then called the global `fetch` with `redirect: "follow"`. A listed API that answered with
a redirect, whether by design, through an open redirect, or after a takeover, could send the server to any host:
`http://169.254.169.254/latest/meta-data`, `http://localhost:6379`, an internal admin service. The JSON answer then
landed in the page's payload, readable by every visitor. 0507 says "no request leaves" for an unlisted origin; the
redirect broke that promise. Severity: **medium** (SSRF with the answer reflected), needing a listed origin that
redirects.

## Decision

- Other origins are fetched with `redirect: "manual"`. Each `Location` is resolved against the current URL and
  followed only when its origin is the `apiBase` origin or in `fetch.origins`; otherwise the line gets an error
  (`... redirected to <origin>, which is not in the fetch origins of the config.`) and nothing is requested.
- The page's own origin is **not** a valid redirect target over the network. It comes from the request's `Host`
  header, which the client writes, so allowing it would let a request with `Host: 127.0.0.1:6379` turn a listed
  API's redirect into a request to that address. A line that targets the own origin directly is still dispatched
  in process, as before.
- At most five redirects, then an error.
- An `Authorization` header set by the line is dropped when a redirect changes origin, as browsers do.

## Not changed

Same-origin lines are dispatched in process and never follow redirects (a 3xx answer is an error, as before). No
time or size limit was added to answers from listed origins; that is an availability trade-off recorded in 0795,
since settled by [0816](0816-fetch-line-limits.md).

Test: `packages/whippet/test/security/audit.test.ts`, "server-side fetch lines and redirects (0796)".
