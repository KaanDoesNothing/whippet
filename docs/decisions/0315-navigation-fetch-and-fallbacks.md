# 0315: Fetching the next page, and when to load fully instead

**Status:** accepted, 2026-12-30. Part of [0011](0011-navigation-spa-effect.md).

The next page is fetched with `x-whippet-navigate: 1` (same origin, credentials, redirects followed). The server
answers with the same full page as for any request; **no server change** was made. A body-only answer would save
a little transfer but would split HTTP caching (`Vary`), and the head is needed anyway for the merge. The header
lets logs and middleware tell the two apart.

| Answer                                                        | What happens                                       |
| ------------------------------------------------------------- | -------------------------------------------------- |
| HTML, same origin, with the settings tag of the same build    | swapped in, whatever the status (a 404 page shows) |
| a redirect, final URL on the same origin                      | followed, swapped in, the final URL shown          |
| 409, 204, 205                                                 | full load                                          |
| not `text/html` (JSON, a file)                                | full load                                          |
| a redirect to another origin (fails in same-origin mode)      | full load, which follows it                        |
| no settings tag (not a Whippet page, or navigation off there) | full load                                          |
| another build id in the tag (a deploy since the page loaded)  | full load                                          |
| network error, or any exception in navigation itself          | full load                                          |

Back and forward that cannot swap call `location.reload()`, since the address bar already shows the entry. A
newer navigation aborts the one in flight.

Nothing is evaluated from strings: the script works under `script-src 'self'` without `'unsafe-eval'`, and its two
elements (progress bar, announcer) are styled through the CSSOM, which `style-src 'self'` without
`'unsafe-inline'` allows. The browser tests run under exactly that policy and fail on any violation.
