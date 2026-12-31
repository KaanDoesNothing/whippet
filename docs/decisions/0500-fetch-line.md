# 0500: The `fetch` line

**Status:** accepted, 2026-12-30. Implements item 1 of [0014](0014-static-spa-and-client-fetch.md) and its
addition (server fetch and hydration).

## Syntax

```pug
@client
  state page = 1
  fetch posts: Post[] = `/api/posts?page=${page}`, { lazy: true }
```

`fetch name = url`, with an optional data type after the name and an optional options object after the URL. The
URL ends at the first comma outside brackets (so `url("/x", 1)` is one URL); what follows must be one object
literal in braces (WHIP2008 otherwise). The AST node is `Fetch { name, nameSpan, type, url, options }` in
`ClientSection.fetches`, in source order.

## Names

A fetch name is client state for every rule (`kind: "client"`): browser code reads it as `$$s.state.posts`, and
`@if`/`@for` on it become client-rendered blocks ([0501](0501-client-rendered-blocks.md)). Assigning the name
itself is WHIP3009 ("the runtime fills it"); its fields may change (`posts.data = []`), as Nuxt allows.

A page's route data (`params`, `query`, `@route` loads) now has the kind `load` in the name table, so browser code
that reads it, such as a fetch URL with `params.id`, captures the exact path like any server value. Before, these
names had no kind and were left as written, which would have been a `ReferenceError` in the browser.

## Tooling

- Formatter: `fetch name: Type = url, { options }`, the type as written, the URL and options formatted as
  expressions; the line keeps its place among `state` and `store` lines.
- ESLint parser: a `WhipFetch` node (`id`, `typeAnnotation`, `url`, `options`), declared like a `const` with the
  URL as its value, so the names it reads and the type's imports count as used.
- Grammar: `declaration-fetch`, with the scopes `storage.type.fetch.whip` and `variable.other.fetch.whip`.
- Language server: `state`, `store` and `fetch` complete in `@client`.
- Shadow (`whippet check`): `const posts = $$fetch<Post[]>(() => (url), () => (options))`, where `$$fetch<T>` takes
  `url: () => string | URL` and `options?: () => FetchOptions<NoInfer<T>>` and returns `FetchResult<T>`.
  `FetchOptions`, `FetchResult` and `FetchError` are exported from `whippet-lang/client`.
