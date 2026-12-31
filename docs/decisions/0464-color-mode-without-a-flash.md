# 0464: Color mode without a flash, under a strict Content-Security-Policy

**Status:** accepted, 2026-12-30. Part of [0460](0460-built-in-extras.md).

## The problem

The mode a visitor wants is known only in the browser (`localStorage`, `prefers-color-scheme`). If it is applied
after the first paint, a dark-mode visitor sees a white page flash. Nuxt Color Mode solves it with an inline script
in the head, which a strict policy (`script-src 'self'`, as every browser suite here uses, 0363) blocks.

## Options

1. **Inline script with a nonce or hash:** needs per-response nonces or a hash in the app's policy; the plugin's
   policy option has no nonces yet (0202).
2. **A cookie the server reads:** the HTML would differ per visitor, which breaks prerendering, static builds and
   the page cache (0413); and "system" cannot be known on a first visit without client hints that only Chromium sends.
3. **A blocking external script:** a classic `<script src>` without `async`/`defer` in the head runs before the body
   is parsed, so before the first paint. Same-origin, so `script-src 'self'` allows it.

## Decision

Option 3. `colorMode: true | { default, storageKey, attribute }`; `@whippetHead` writes
`<script src="<path>/color-mode.<hash>.js" data-w-color-mode data-w-color-key=… data-w-color-attribute=…
data-w-color-default=…>`. The script (hand-written, under 600 bytes, the same for every site) reads its settings
from `document.currentScript`, the saved choice from `localStorage` (blocked storage is tolerated), else the system,
and sets the `light`/`dark` class (or `data-theme`), `style.colorScheme` (CSSOM, not restricted by `style-src`) and
`data-w-color-preference`. Its URL holds a hash, so after the first page it comes from cache; the cost on a first
visit is one small same-origin request. Settings values are checked against patterns without quotes or `<`.

The attribute names start with `data-w-color-`: `data-w-key` would collide with the morph's key attribute, which
the navigation bundle test checks is absent.

Navigation (0310) copies the next page's `class` onto `<html>`, which the server rendered without the mode, so
`swap.ts` calls `reapplyColorMode()` right after. A static build writes the script into `public/` (0467).

`examples/site/test/color-mode.e2e.ts` records `<html>`'s class on every animation frame from document start and
checks that no frame with a body is painted in the wrong mode, under `script-src 'self'`, with no CSP violation.

The docs site's own `theme.js` was replaced by this feature (same storage key, so readers keep their choice).
