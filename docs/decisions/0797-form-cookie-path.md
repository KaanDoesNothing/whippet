# 0797: The refused-post cookie's `Path` cannot carry attributes

**Status:** accepted, 2026-12-31. Finding 2 of [0795](0795-request-surface-audit.md). Amends
[0452](0452-refused-posts-without-javascript.md).

## Problem

`form.retry(result, to)` and the page render that reads the cookie back wrote `Set-Cookie` by hand with
`Path=<pathname>`. `URL` leaves `;` in a path as it is, so a path such as `/contact;Domain=example.com;SameSite=None`
added attributes to the header. The clearing cookie uses the **request's** path, which the client chooses, so any
link could do it while a refused-post cookie was present. Browsers only accept a `Domain` that matches the host, and
the cookie holds the visitor's own sealed values, so the reach is small: widening the cookie to a parent domain,
changing `SameSite`, or `Max-Age`. Severity: **low** (header attribute injection), fixed because the cause is a
general one.

## Decision

The path goes through `cookiePath`, which takes the URL's pathname and writes `;` as `%3B`. Other characters that
would matter (controls, spaces, quotes) are already percent-encoded by `URL`. A cookie for such a path no longer
matches it, so the values of that one refused post are not shown again; that is acceptable for a path nobody uses
legitimately.

The other hand-written `Set-Cookie` headers (locale, maintenance bypass) use the fixed `Path=/` and values from a
fixed set or a hash, so they need nothing.

Test: `packages/whippet/test/security/audit.test.ts`, "the refused-post cookie (0797)".
