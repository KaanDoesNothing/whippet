# 0416: The public config in the browser

**Status:** accepted, 2026-12-30. Security-relevant.

Only `runtimeConfig.public` reaches the browser. When it is not empty, `@whippetHead` writes
`<script type="application/json" id="whippet-config">...</script>` with `<`, `>` and `&` escaped as `<` and so
on, so no value can close the tag or start markup. The browser never runs a JSON script, so it needs no CSP
allowance. `publicConfig()` from `whippet-lang/client` parses it once and freezes it (`{}` without the tag).

The tag shares the head slot of the navigation script, so it is on every page with `@whippetHead`. A test renders a
page with a private value set and checks that neither the value nor its key appears in the HTML.
