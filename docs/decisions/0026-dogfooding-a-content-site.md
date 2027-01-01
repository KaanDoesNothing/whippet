# 0026: Dogfooding a content site

**Status:** accepted, 2027-01-01. The issue tracker (0870) found eight bugs that every example had missed, all in an
interactive, signed-in app. A content site uses a different half of Whippet: Markdown collections, images, static
and prerendered output, i18n routing, SEO, feeds, search, and forms without JavaScript.

`examples/magazine` is a bilingual magazine built only from the docs and the public API: articles and authors as
Markdown collections with frontmatter, tags and pagination, responsive images, RSS and Atom feeds, a sitemap, Open
Graph images, client-side search over a build-time index, a contact form that works without JavaScript and sends
mail through a job, a newsletter sign-up, dark mode, a static build (`--static`) and a prerendered build served by
`whippet start`, the Vercel preset, and Lighthouse-style checks (page weight, CLS-free images, no render-blocking
script). Bugs found in Whippet are fixed with tests; friction is fixed or recorded with a proposal; template syntax
is never changed without the user.
