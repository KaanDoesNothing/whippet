# 0407: Responses in the cache

**Status:** accepted, 2026-12-30. Security-relevant.

A cached `Response` is stored as `{ status, headers, body, base64 }`: text types as text, others as base64. Headers
that belong to one request or connection (`Set-Cookie`, `Date`, `Content-Length`, `Connection`, ...) are never
stored. A response is storable only when it is a `200` without `Set-Cookie` and without `Cache-Control: private` or
`no-store`; other responses pass through uncached. Each hit builds a new `Response`, since a body reads once.
