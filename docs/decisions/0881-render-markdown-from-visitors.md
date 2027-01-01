# 0881: renderMarkdown for Markdown that visitors write

**Status:** accepted, 2027-01-01. Found by the tracker dogfood app ([0025](0025-dogfooding.md) item 1, findings in
[0870](0870-dogfooding-findings.md)). Builds on the compile-time renderer of [0143](0143-markdown-rendering-and-security.md) and
the `@markdown` blocks of [0162](0162-markdown-blocks.md). No syntax change, no new dependency.

## Problem

An issue tracker renders issue descriptions and comments written as Markdown. Whippet renders Markdown only at
compile time: `.md` files and `@markdown` blocks, whose values are escaped and never read as Markdown. Nothing in the
docs or the public API renders text that arrives at request time.

The obvious path for an app author is Bun's own `Bun.markdown.html(text)` and `@html`. It passes raw HTML and
`javascript:` links through unchanged, so every comment is a stored cross-site scripting hole. The reference already
warns that `@html` must never receive what a user typed, which leaves the author with no safe way at all.

## Decision

`renderMarkdown(text, options?)` in `whippet-lang/content` renders visitor Markdown to HTML that is safe for `@html`.
It reuses the compile-time renderer (`compiler/markdown/render.ts`) rather than a second one, so both share one set of
rules:

- Raw HTML, inline and block, is always escaped, whatever `markdown.allowHtml` says. HTML comments are dropped.
- Link and image URLs pass the attribute allow list; a blocked one becomes `about:invalid#whippet-unsafe-url`.
- `::Name` lines are plain text: no directives are scanned, so a visitor cannot call a component.
- Heading ids get the prefix `user-content-` (option `idPrefix`), as GitHub does, so a heading named like an element
  of the page cannot clash with it or clobber a global of the same name.
- Links get `rel="nofollow ugc noopener"` (option `rel`; `""` leaves it out), so spam links earn nothing. Only the
  renderer's own `<a href="` is rewritten: every `<` in text is escaped before, so text cannot forge one.
- `\r\n` is read as `\n`, as browsers send textarea values.

No highlighter is run: a highlighter returns HTML that is inserted as is, and it is configured for trusted content.

## Alternatives

- **A `SafeHtml` type that `@html` alone accepts.** Stronger, but a change to the template language; left for a
  later decision, recorded in 0870.
- **`markdown` as a filter in templates.** New syntax, refused for the same reason.

## Limits

- Images from any `https` address are allowed, as in `.md` files. An app that must not load third-party images
  sets an `img-src` Content Security Policy.
- No emoji shortcodes and no highlighting.
