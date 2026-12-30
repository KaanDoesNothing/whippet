# 0163: Collections through the config: `content("blog")`

**Status:** accepted, 2026-12-30. Completes [0144](0144-content-collections.md).

## Decision

```ts
defineConfig({
  content: {
    dir: "app/content", // the default
    collections: { blog: { schema: t.Object({ title: t.String(), date: t.Date() }), sort: "date" } },
  },
});
```

- `content(name)` from `whippet-lang/content` loads `<content dir>/<name>` with the collection's options (`schema`,
  `sort` key, `order`, `wordsPerMinute`, `pattern`, `allowHtml`) through `loadCollection`. A folder without an
  entry in `collections` is still a collection, without a schema. Sort functions are not config options: a route
  sorts the returned array itself.
- **Where it finds the project:** the `whippet()` plugin records its `root`, `content` and `markdown` options when
  it is created (`configureContent`), so `content()` works in `@route` loads without arguments. One app per process
  is the normal case; with several, the last one created wins.
- **Caching:** entries are read on the first call and kept for the process: production files never change, and
  `whippet dev` restarts the process after every change. A failed read is not kept.
- `content(name, options)` replaces the config's options for one call and types the entries by its own schema.
- **Types:** `content("blog")` is typed through the augmentable `ContentCollections` interface
  (`declare module "whippet-lang/content" { interface ContentCollections { blog: Static<typeof post> } }`), the
  pattern `Context` and `Session` already use. Without it, `data` is `Readonly<Record<string, unknown>>`.
- **Raw HTML per collection:** the loader applies a collection's `allowHtml` to its files whether they are listed,
  imported or routed, so one file never renders with two policies.
- The collection loader, and with it the Markdown compiler, is imported on the first `content()` call, so an app
  without collections does not load the compiler at runtime.

## Gaps

Reading a collection compiles each file once per process to get its frontmatter, so a built server loads the
Markdown compiler (and `oxc-parser`, which the compiler imports) when `content()` is first called. A build-time
manifest of frontmatter would remove that; it is left until it matters.
