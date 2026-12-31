# 0743: Cache tags on responses

**Status:** accepted, 2026-12-31. Item 2 of [0020](0020-next-wave.md).

## Decision

A response of a page or server route that goes through the route rules is tagged with:

1. the **`tags`** of every route rule that matches its path (they add up, unlike other settings, where the most
   specific rule wins): `routeRules: { "/blog/**": { swr: 600, tags: ["blog"] } }`;
2. the **names of the models the request read**: `db.posts.all()`, `.first()`, `.count()` and relations loaded
   with `with()` record `posts` in an `AsyncLocalStorage` scope around the request.

With the new top-level option **`cdn`** (`true` or `{ purge, headers }`), the tags are sent as `Surrogate-Key`
(Fastly, space separated) and `Cache-Tag` (Cloudflare, comma separated) by default, or the headers listed in
`cdn.headers`, which also accepts `cdn-tag` (Bunny, comma separated). A value stops before 1024 bytes, Bunny's limit.
Characters outside letters, digits, `_`, `.`, `:` and `-` become `-`, so a tag never breaks a header or a key.

Without `cdn`, no header is sent; the tags still go to the page cache's index (0744).

## Pages with tags are rendered whole

A page whose rule has `tags` is sent whole, never streamed (0741), so models read by deferred loads are in its tags
too. A page under a `cache` rule is sent whole already.

## Security

The headers name model names and the developer's tags, nothing from the request. A CDN in front of a site that
varies by cookie must still be told what to cache (`Cache-Control: s-maxage` in the rule's `headers`); 0413's advice
holds. Responses to personal requests carry tags too; they are harmless, since `private, no-store` keeps them out of
shared caches.

## Gaps

- Reads through `db.query(sql\`...\`)` are not tagged: the model is not known from SQL text. Tag such pages in their
  rule.
- Tags are per model, not per row (`posts:42`): a write to any post purges every page that read posts.
