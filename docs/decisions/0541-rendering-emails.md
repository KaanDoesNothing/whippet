# 0541: Rendering emails: inlined styles, a table wrapper and a text version

**Status:** accepted, 2026-12-30. Part of [0540](0540-email-entry-and-config.md).

## Templates are components

An email is an ordinary `.whip` component in `app/emails`, so there is no new syntax. Its `title` element becomes the
subject and a `meta(name="preheader" content=...)` the preheader; both are moved into the head. Options of `send`
override them. Live components are refused: an email has no page for actions.

## Our own inliner instead of a dependency

Mail clients drop `<style>` elements or parts of them, so rules must be written into `style` attributes. Libraries
that do this (juice, css-inline) pull in a full CSS parser and selector engine, or native code. Whippet only inlines
what it renders itself, so a small, tested inliner is enough and needs no decision about a dependency:

- `src/email/html.ts`: a tolerant HTML tree (never throws; raw text elements, comments, void elements). Values stay
  escaped as written, so writing the tree back changes only what the inliner touched.
- `src/email/inline.ts`: splits the CSS into rules it can match (type, `*`, class, id, `[attr]`, `[attr=v]`,
  `[attr~=v]`, `:root`, compounds, descendant and child combinators) and the rest. Matching rules are applied in
  cascade order: specificity, source order, the element's own `style`, then `!important`. Custom properties inherit
  and `var()` is resolved, because few clients know custom properties.
- Everything else (media queries, notably `prefers-color-scheme: dark`, pseudo-classes, `@font-face`) stays in one
  `<style>` element for clients that read it.
- `@style` scopes rules with `data-w-xxxx` attributes (0151). They are kept only when remaining CSS selects them.

## Defaults for mail clients

A template without an `html` element is placed in a centred table 600 px wide (`width` option). Tables get
`role="presentation"` and zero `cellpadding`, `cellspacing` and `border`; images `border="0"` and an empty `alt` when
missing. The head gets charset, viewport, `x-apple-disable-message-reformatting`, `color-scheme` and
`supported-color-schemes` (`light dark`), so clients use the email's own dark styles instead of inverting colors. The
preheader is a hidden `div` followed by zero-width fillers so clients do not pull body text into the preview.

## The text version

Made from the same tree: blocks become paragraphs, `li` a dash line, `br` a line break, table rows lines and cells
spaces, `a` reads `text (url)` (just the URL when both are the same; `mailto:` without the scheme; `#` and
`javascript:` links as text only), `img` its `alt`. Hidden elements (`hidden`, `aria-hidden="true"`,
`display: none`, the preheader) are left out. Lines wrap at 78 characters, never inside a word, so links keep working.
