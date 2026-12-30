# 0310: The `navigation` option

**Status:** accepted, 2026-12-30. Implements [0011](0011-navigation-spa-effect.md).

## Decision

```ts
whippet({ secret, navigation: true });
whippet({ secret, navigation: { prefetch: "hover", progress: true, cache: 10 } });
```

- Off by default. `true` means `{ prefetch: "hover", progress: true, cache: 10 }`.
- `prefetch`: `"hover"` fetches a link on hover, keyboard focus (after 65 ms) and pointer press; `"viewport"` also
  fetches every eligible link when it scrolls into view; `false` prefetches only links marked `data-prefetch`.
  A link's own `data-prefetch="hover" | "viewport" | "false"` wins over the site's setting.
- `progress`: the bar after 150 ms.
- `cache`: how many pages the back/forward cache and the prefetch cache each keep, `0` to `50`. `0` turns both
  off (back and forward then always fetch).
- Values are checked at startup (`navigationConfig`), because a plain JavaScript config is not type checked.

The browser learns the settings from one `<meta name="whippet-navigation" content="{json}">` that `@whippetHead`
writes before the script. The JSON also carries the build id (decision 0181), which is how a page of another
build is recognised (0315). The build id is already readable in every snapshot, so the tag reveals nothing new.

The option belongs to the plugin and so to `whippet.config.ts` (decision 0114). `whippet build` reads it to write
the script into the output (`_whippet/navigate.js`), and the production server serves that file when it exists,
bundling from source otherwise.
