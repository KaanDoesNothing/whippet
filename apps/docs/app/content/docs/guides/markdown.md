---
title: Markdown and content
description: ".md pages, frontmatter, the page prop of layouts, components in Markdown, collections, @markdown and raw HTML."
imports:
  Callout: ../../../components/Callout.whip
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

Markdown is part of Whippet, not a plugin: a `.md` file compiles to the same kind of component as a `.whip` file, so it can be a page, be imported, or be listed in a collection. Rendering uses Bun's built-in Markdown parser and happens when the file compiles, so a Markdown page costs one string per request.

A `.md` file under `app/pages` is a page, named like a `.whip` page: `about.md` is `/about`, `docs/index.md` is `/docs`. A `.md` and a `.whip` file for the same route stop the server from starting. It is wrapped in the `_layout.whip` files of its folders like any page.

::Snippet(file="framework/app/pages/docs/install.md")

## How it works

### Markdown pages

The YAML between the `---` lines is the frontmatter. Every heading gets an `id` made the way GitHub makes them (`## Requirements` becomes `requirements`), so links to sections keep working.

With `i18n`, `about.fr.md` is the French text of `about.md`, served at `/fr/about`; see [translated content](/guides/internationalization#translated-content). Collections can have a folder per language the same way, with `i18n: true`.

### Titles and layouts

Every layout receives one prop, `page`, which says what it is wrapping: the page's `title`, its URL `path`, and for a Markdown page its `frontmatter` and `headings`. A layout that declares it can fill the `<title>` and a table of contents:

::Sample(name="framework/app/pages/docs/_layout")

The title is a `.whip` page's `@route` load named `title`, otherwise a Markdown page's frontmatter `title`, otherwise its first `#` heading, otherwise `null`. A layout that does not need it simply does not declare the prop.

### Components in Markdown

A line that starts with `::` calls a component imported in the frontmatter, with the same attribute syntax as a template: `::Badge(count={frontmatter.tags.length})`. Lines indented two spaces below it are its children, as Markdown. A `::` line inside a fenced code block is text.

::Callout(title="Formatting Markdown with Prettier")
  Prettier's Markdown formatter does not know the indented children of `::Name` and moves them out of the call. Put `<!-- prettier-ignore -->` on the line before the call, as above, or list your content folders in `.prettierignore`. The comment never reaches the page.

There is no `{expression}` in `.md` text: braces are common in prose and code samples, and a Markdown file has no props. Data reaches a component through its attributes, which are code.

### Code blocks

Fenced code blocks that name a language are highlighted when the file compiles, by the function the config gives as `markdown.highlight`. It receives the code and the language and returns HTML, which is inserted as is, so it must escape the code. A highlighter that throws produces warning WHIP6006 and the block is shown plain. Without one, code is escaped into `<pre><code class="language-…">`.

::Snippet(file="framework/content-config.ts")

### Collections

A collection is a folder under the content directory, `app/content` unless the config sets `content.dir`. Files there are not pages. `content("blog")` from `whippet-lang/content` reads `app/content/blog/**/*.md`, checks each file's frontmatter against the collection's schema, and sorts the entries by `date`, newest first, unless the config names another key:

::Sample(name="framework/app/pages/blog/index")

Each entry has `slug` (the path without `.md`, or the frontmatter's `slug`), `data` (the frontmatter, decoded by the schema, so `t.Date()` gives a `Date`), `headings`, `words`, `readingTime` in minutes, and `load()`, which imports the page to render it:

::Sample(name="framework/app/pages/blog/[slug]")

A collection's `pattern` is a glob of the files it reads, relative to its folder (to each language folder with `i18n: true`): `"**/*.md"` by default, every Markdown file below it; `"*.md"` only the top level; `"2026/*.md"` one folder; `"{guides,tutorials}/**/*.md"` two of them. Files the pattern leaves out are not entries, and their slugs can be reused.

A file whose frontmatter does not match the schema stops the request with an error that lists every problem in every file, so a typo cannot hide. Entries are read once per server process. A script or a unit test that reads a collection without starting the app calls `loadConfig(root)` from `whippet-lang/config` first, so the config's schemas apply there too. `content(name, options)` takes the same options as the config for one call, and types the entries by that schema.

To type `content("blog")` from the config's schema, declare it once:

::Snippet(file="framework/content.ts")

An RSS or Atom feed of a collection is one call, `feed()`; see [feeds](/guides/feeds).

### Markdown inside templates

A `@markdown` block in a `.whip` file is Markdown with `{expression}` interpolation, read like a `p.` text block: every line indented below it belongs to it, `//` is text, and `\{` writes a brace.

::Sample(name="markdown/Welcome")

::Output(name="markdown/Welcome")

The Markdown is rendered when the template compiles. Each value is filled in when the page renders, escaped, and never read as Markdown or HTML, so a name with `**` or `<` in it shows as written.

- Values may appear in text, in image alt text and in link titles.
- A value in a link or image URL, or in a code fence's language, is error [WHIP6008](/errors/whip6008): the URL could not be checked, because the Markdown was rendered before the value existed. Write such a link as an element, `a(href={url}) Open`, where the URL is checked.
- Raw HTML inside a `@markdown` block is always shown as text. The template around it can write any element.
- Heading ids come from the heading's fixed text, so `## Welcome, {name}` is `welcome` for every visitor.

### Markdown from visitors

Comments, issue descriptions and other Markdown that visitors write arrive at request time. `renderMarkdown(text)` from `whippet-lang/content` renders them with the same renderer, and its result is safe to write with `@html`:

::Snippet(file="framework/app/components/CommentBody.whip")

- Raw HTML, inline or as a block, is always shown as text; `allowHtml` does not apply.
- Link and image URLs pass the same allow list as template attributes: `javascript:` becomes a link that goes nowhere.
- Heading ids start with `user-content-`, so a heading cannot take the id of an element of your page. `idPrefix` changes it.
- Links get `rel="nofollow ugc noopener"`; `rel` changes it, and `""` leaves it out.
- `::Name` lines are plain text: components are for Markdown your team writes.

Never render such text with `Bun.markdown.html`: it passes raw HTML and `javascript:` links through.

## Options

The frontmatter of a `.md` page:

- `title` becomes the page title its layouts receive (see "Titles and layouts" above).
- `imports` names the components the page calls. It is removed from the frontmatter the page exports.
- `prerender: true` writes the page as a static file in every build, and `prerender: false` keeps it out of a prerendered build; see [prerendering](/guides/prerendering).
- Every other key, `layout` included, is plain data: Whippet gives it no meaning of its own. Layouts receive the frontmatter, so a layout can switch on `page.frontmatter.layout` to pick a wide or narrow design.

In `whippet.config.ts`:

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `markdown.highlight` | `(code, lang) => html` | none: code is escaped | `highlight` from your highlighter |
| `markdown.allowHtml` | boolean | `false` | `true` for Markdown your team writes |
| `markdown.emoji` | boolean | `false` | `true` for `:shortcode:` emoji ([emoji](/guides/emoji)) |
| `content.dir` | path | `"app/content"` | `"content"` |
| `content.collections` | per collection: `schema`, `sort`, `order`, `wordsPerMinute`, `pattern`, `allowHtml`, `i18n` | none | `{ blog: { schema, sort: "date" } }` |

## Security

### Raw HTML and security

Raw HTML in `.md` files is off by default: a `<script>` or `<div>` in the Markdown is shown as text. `markdown.allowHtml` in the config turns it on for every `.md` file, and a collection's own `allowHtml` for that folder only. Turn it on only for Markdown your team writes. Never for Markdown that visitors send, such as comments: raw HTML can run scripts in your pages.

Whatever the setting, every link and image URL passes the same allow list as template attributes. A `javascript:` link becomes a link that goes nowhere, with warning [WHIP6007](/errors/whip6007).

## Limits

- There is no `{expression}` in `.md` text; data reaches a component through its attributes.
- In a `@markdown` block, a value in a link or image URL, or in a code fence's language, is error [WHIP6008](/errors/whip6008).
- Heading ids come from the heading's fixed text, so `## Welcome, {name}` is `welcome` for every visitor.
- Collection entries are read once per server process.
- Prettier's Markdown formatter moves the indented children of `::Name` calls; see the note above.
