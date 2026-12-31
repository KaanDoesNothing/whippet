# 0481: A `pattern` in a server route's params schema

**Status:** accepted, 2026-12-30. Closes item 5 of [0459](0459-gaps-after-forms-and-data.md).

## Finding

The coercing params validator is not at fault: `t.String({ pattern })` on `[key].ts` accepts matching keys through
the plugin, also with `maxLength` and alternations, and `t.RegExp(/.../)` works too
(`test/router/body-limit.test.ts`). The likely cause of the 404 in 0459 is the string literal: in `"^[\w-]+\.png$"`
JavaScript drops the unknown escapes, so the pattern compiled is `^[w-]+.png$`, which refuses every key with a
digit. Unicode property escapes (`\p{L}`) also match nothing, because TypeBox compiles patterns without the `u`
flag.

## Decision

Nothing in the syntax changes. A refused params schema stays a bare `404` (the URL names nothing), and in
development the server log now says why, with the pattern as compiled and without the value:

```text
whippet: GET /api/lost/:key: the params schema refused the request (/key: Expected string to match '^[w-]+.png$'); answered 404.
```

The server-routes guide shows the doubled backslashes and `t.RegExp`.
