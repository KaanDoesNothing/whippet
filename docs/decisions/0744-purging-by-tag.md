# 0744: Purging by tag

**Status:** accepted, 2026-12-31. Item 2 of [0020](0020-next-wave.md).

## Decision

`purgeTags(tags)` (internal) removes, for each tag, every page the built-in page cache stored with it, then calls
`cdn.purge(tags)` once. It is called by:

- **`invalidate(name)`** without a key, from `whippet-lang/storage`: besides the entries of the `cached()` function
  called `name`, `name` is purged as a tag. `invalidate("posts")` therefore clears cached functions, cached pages
  and CDN copies of everything tagged `posts`. `invalidate("pages")` keeps its meaning (every cached page, locally).
- **Model events** (0555): after a create, update or delete of `posts` commits, before the listeners run.

The page cache keeps an index in its storage: `tags:<tag>:<hash>` holds the key of a stored page. It is written when
a tagged response is stored, and read and cleared on purge. An index entry whose page has expired is harmless and
goes with the next purge of its tag.

## Failures

The data has changed when a purge runs, so a purge never fails the write or `invalidate()`: a storage error or a
purger that throws is logged (`page cache purge failed`, `CDN purge failed`). The purger is awaited, so a slow CDN API
slows the write that triggered it; the guide suggests a timeout in the purger (`AbortSignal.timeout`).

## The purger is the app's code

`cdn.purge` is a plain async function, so no CDN SDK is a dependency. The CDN caching guide has checked examples
for:

- **Cloudflare:** `POST https://api.cloudflare.com/client/v4/zones/{zone}/purge_cache`, `Authorization: Bearer`,
  body `{ "tags": [...] }`, header `cache-tag`.
- **Fastly:** `POST https://api.fastly.com/service/{service}/purge` with `Fastly-Key` and `Surrogate-Key: a b c`,
  header `surrogate-key`.
- **Bunny:** `POST https://api.bunny.net/pullzone/{id}/purgeCache` with `AccessKey`, body `{ "CacheTag": "..." }`
  (one tag per call), header `cdn-tag`.

None of them was deployed or called against a real account; the guide says so.

## Telemetry

A purge is one `cache.purge` span with the tags as `whippet.cache.tags` (0728).
