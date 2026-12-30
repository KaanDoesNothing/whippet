# 0143: Markdown rendering and its security rules

**Status:** accepted, 2026-12-30.

## Rendering

The compiler uses `Bun.markdown.render` with a callback for every element and writes all HTML itself. In Bun
1.5 the callbacks receive decoded text, so nothing is escaped unless the compiler escapes it, and the compiler
does so for every text node with the runtime's `escape`. GFM tables, strikethrough, task lists and autolinks
are on. Autolinked `www.` addresses get `http://` and bare e-mail addresses get `mailto:`, as GFM implies. Table
alignment is written as `align`, not `style`, so pages with a strict Content Security Policy keep it. Task list
items render a disabled checkbox.

## Raw HTML: off by default

Without `allowHtml`, HTML blocks are parsed as paragraphs (`noHtmlBlocks`) and inline tags arrive as text, so
both are shown escaped. `noHtmlSpans` is not used: in Bun 1.5 it also disables `<https://…>` autolinks.
Single-line HTML comments are the exception: they are dropped, with their line, because they are notes for
authors and tools (`<!-- prettier-ignore -->`, see 0141) and never visible in HTML. Inside code they stay text.

With `allowHtml: true`, block HTML passes through, and an inline text node that is exactly one HTML tag,
comment, processing instruction, declaration or CDATA section passes through too (Bun delivers inline HTML that
way). Such a node is wrapped in NUL markers while the rest of the tree renders, and unwrapped at the end, so
code spans and code blocks that contain tags still escape them. NUL in the source is replaced with U+FFFD, so
the marker cannot be forged. Known limit: a backslash-escaped tag (`\<b>`) is indistinguishable from a real one
in Bun's output and passes through when raw HTML is allowed. `allowHtml` is for Markdown the developer wrote;
never for user content.

## URLs

Every link `href` and image `src` passes the same scheme allow list as template URL attributes (`isSafeUrl`,
decision [0021](0021-escaping-contexts.md)), after decoding character references the way a browser would
(`decodeForCheck`), because `Bun.markdown` leaves `&#58;` in URLs as written. A URL that fails becomes
`about:invalid#whippet-unsafe-url` and is reported as WHIP6007, a warning with the URL's position. This applies
with or without `allowHtml`; URLs inside raw HTML are not checked, which is why raw HTML is opt-in. Titles and
alt text are escaped; alt text is the image description's plain text.

## Code

Fenced blocks that name a language call the injected `highlight(code, lang)` at compile time; its HTML is
inserted as is (the highlighter is trusted build code, like Shiki in the docs). Blocks without a language, and
every block when no highlighter is given, render as `<pre><code class="language-x">` with escaped content. A
highlighter that throws is WHIP6006, a warning pointing at the fence, and the block is shown plain, so one
unknown language does not stop a build.

## Known gaps in Bun 1.5's renderer

`Bun.markdown.render` has no callback for line breaks: hard breaks (two trailing spaces or a backslash) come out
as a newline, not `<br>`. Link titles keep their backslash escapes. Both are cosmetic; neither affects escaping.
