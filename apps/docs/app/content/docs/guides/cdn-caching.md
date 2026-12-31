---
title: CDN caching
description: "Cache tags on every page, Surrogate-Key and Cache-Tag headers, and purging a CDN when data changes."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

A CDN can keep copies of your pages near your visitors, but it has to forget them when the data behind them changes. Whippet tags every page with the models it read and the tags of its route rule, sends the tags in the headers CDNs understand, and purges them when you call `invalidate()` or write to a model.

::Snippet(file="framework/config-cdn.ts")

A blog post page that reads `db.posts` and `db.users` goes out with `Cache-Tag: blog,posts,users`. When anything writes to `posts`, Whippet asks Cloudflare to purge the tag `posts`, and the next visitor gets a fresh page.

## How it works

### Tags

A response gets these tags:

1. The `tags` of every route rule that matches its path. They add up: a page under both `/blog/**` and `/blog/news/**` carries the tags of both.
2. The name of every model the request read: `all()`, `first()`, `find()`, `count()` and relations loaded with `with()`.

With `cdn` in the config, the tags go in `Surrogate-Key` and `Cache-Tag`, or in the headers `cdn.headers` names. Without it, no header is sent, and the tags are still used by the built-in page cache.

A page whose rule has `tags` is rendered whole, never [streamed](/guides/streaming), so loads that finish late are part of its tags too.

### Purging

A tag is purged:

- by `invalidate("posts")` from `whippet-lang/storage`, which also removes the entries of a `cached()` function called `posts`;
- after a create, update or delete of a model commits: `db.posts.update(...)` purges `posts`.

Purging removes the pages the [page cache](/guides/caching-and-route-rules) stored with the tag, then calls `cdn.purge(tags)`. A purge never fails the write or the `invalidate()` call: an error is logged as `CDN purge failed` and the data change stands.

### Other CDNs

`cdn.purge` is your own function, so no CDN library is needed. Fastly and Bunny need their own headers and APIs:

::Snippet(file="framework/cdn-purgers.ts")

Use one of them as the whole option: `cdn: fastly`.

## Options

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `cdn` | `true` or an object | off | `cdn: true` |
| `cdn.headers` | list of `"surrogate-key"`, `"cache-tag"`, `"cdn-tag"` | `["surrogate-key", "cache-tag"]` | `["cache-tag"]` |
| `cdn.purge` | `(tags) => Promise<void>` | none | see above |
| `routeRules[...].tags` | list of strings | none | `{ "/blog/**": { tags: ["blog"] } }` |

## Security

Tags name your models and the tags you chose, never anything from the request. Tagging does not make a page cacheable: the CDN decides that from `Cache-Control`. Set `s-maxage` only on pages that are the same for every visitor, in the rule's `headers`, as the example does. A page that shows who is signed in must not be kept by a shared cache.

The purger holds an API token. Read it from the environment, never from the config file, and give the token only the purge permission.

## Limits

::Callout(title="These examples were not run against a real CDN" tone="warning")
  The Cloudflare, Fastly and Bunny purgers follow each provider's documented API, and the tests check what Whippet sends to `purge`, but Whippet's own test suite never calls a real CDN. Try a purge by hand once after you deploy.

- A write purges every page that read the model, not only pages that show the changed row.
- Reads through `db.query(sql\`...\`)` are not tagged; add the tag to the rule.
- Headers stop at 1024 bytes of tags. Characters other than letters, digits, `_`, `.`, `:` and `-` become `-`.
- The purger is awaited: a slow CDN API slows the write that caused it. Give it a timeout, as the examples do.
- `invalidate("pages")` empties the page cache but does not purge the CDN; purge everything from your CDN's dashboard.
