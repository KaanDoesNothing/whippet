# 0144: Content collections

**Status:** accepted, 2026-12-30. Implements the core of item 3 of [milestone 4](../plans/milestone-4.md); the
`content("blog")` integration with the config and routing comes later.

## Decision

`src/content/` has a pure part and a thin loader:

- `collection(name, sources, { schema?, sort?, order?, wordsPerMinute? })` takes compiled entries (frontmatter,
  headings, word count, path, a `load()` function) and returns `ContentEntry<Data>[]`: `slug`, `path`, `file`,
  `data`, `headings`, `words`, `readingTime` and `load()`. `Data` is `Static<typeof schema>`, or the plain
  frontmatter without a schema.
- `loadCollection(rootDir, name, options)` globs `<rootDir>/<name>/**/*.md` (or `pattern`), compiles each file
  with `compileMarkdown` for its data, and calls `collection`. It is the only module here that touches files.
  `load()` imports the file, which needs the Bun loader to handle `.md` (not built yet).
- `tableOfContents(headings)` nests headings (0142).

**Validation** uses the Elysia `t` schemas routes use. `elysia` re-exports `t`, `Static` and `TSchema`, and
`elysia/type-system` exports TypeBox's `TypeCompiler`; both are already a peer dependency, so nothing is added.
Entries are checked with `Check`, then `Decode`d, so `t.Date()` turns YAML date strings into `Date`s. Every
problem in every file is collected (first message per field) and thrown as one `CollectionError`, whose
`issues` list `{ file, path, message }`; compile errors appear there with the compiler's code frame.

**Slugs** come from the path without the extension; a final `index` is dropped (`guide/index.md` → `guide`). A
string `slug` in the frontmatter replaces it. Two entries with one slug are an error.

**Sorting** defaults to `date`, newest first. Dates, ISO date strings and numbers compare as numbers, other
values as text. Entries without the key come last; ties are broken by slug, so the order is stable.

**Reading time** is `ceil(words / 200)`, at least one minute. Words are counted from prose text nodes; code
blocks are not counted, inline code is.
