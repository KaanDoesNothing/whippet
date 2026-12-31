# 0434: The `head` option and `addHead`, safe under a strict CSP

**Status:** accepted, 2026-12-30.

A config key `head: { meta?, link?, script? }`, which `addHead` appends to, adds tags to every page's
`@whippetHead`, after the page's own description and Open Graph tags (0214) and before the styles. The tags are
rendered once at startup (`server/head-tags.ts`) and passed to the page styles as `tags`.

The rules keep a strict Content-Security-Policy working (0363):

- only `<meta>`, `<link>` and `<script src>`; inline code (`content`, `children`, `innerHTML` on a script) is
  refused, as is any attribute outside a short allow-list per tag, so no `on*` handlers;
- `href` and `src` must be site paths (`/x`, not `//host`) or `https:` URLs, with `http:` allowed for `localhost`;
- values are escaped; a bad tag stops startup with `whippet: head: script[0]: <problem>. <fix>.`

A module does not change the CSP. A script from another origin still needs that origin in `script-src`, which the
module can add with `extendConfig`.
