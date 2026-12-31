---
title: Content Security Policy
description: "A strict policy for a Whippet app: no unsafe-eval, no inline scripts, styles in production, report-only first."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

A Content Security Policy tells the browser which scripts, styles and other resources a page may load. If an attacker manages to put markup into your page, a strict policy stops their script from running. Whippet escapes values for you; the policy is a second wall behind that.

::Snippet(file="framework/config-csp.ts")

## How it works

### What Whippet needs

| Directive | Whippet needs | Why |
| --- | --- | --- |
| `script-src` | `'self'` | The runtime, its lazy chunks, the page's client bundle and smooth navigation are files served by your app. No inline script, and no `'unsafe-eval'`: browser code is compiled ahead of time. |
| `style-src` | `'self'` in production | `whippet build` writes component styles to files that pages link. `whippet dev` inlines them, so development needs `'unsafe-inline'`. |
| `connect-src` | `'self'` (or `default-src`) | Actions post to `/_whippet` on your own origin. Smooth navigation fetches your own pages. `fetch` lines may also call `apiBase`'s origin and `fetch.origins`, which Whippet adds to `connect-src` for you (see [fetching data](/guides/fetching-data)). |

Nothing else is required. Add what your own pages use: image hosts in `img-src`, a font host in `font-src`.

### Turn it on

1. Start with `reportOnly: true`. The browser reports what the policy would block, in the console, and blocks nothing.
2. Use every page. Fix what is reported, or add the source to the policy if it is yours.
3. Set `reportOnly: false`.

## Options

`securityHeaders.contentSecurityPolicy` in the config sends the header on every response: pages, server routes and static files. Each directive is a key with a list of sources. Keywords keep their quotes, as in `"'self'"`. A directive with an empty list, such as `"upgrade-insecure-requests": []`, is written without a value. `reportOnly: true` sends `Content-Security-Policy-Report-Only` instead, which blocks nothing.

## Security

::Callout(title="Tested under a strict policy" tone="note")
  Every browser test in the repository runs under `script-src 'self'` without `'unsafe-eval'`: the todo, navigation, animations and admin examples, the playground, the tutorial's finished app and the walkthrough on this site. The client component fixtures, the navigation and animations examples and the tutorial's app also use `style-src 'self'`. A violation fails those tests. The browser runtime evaluates nothing from strings: its reactivity and DOM patching are Whippet's own small modules, and every expression in a template is compiled to a function before the page is served.

See [security headers](/concepts/security#security-headers) for the other headers Whippet sends, and what the policy does and does not protect.

## Limits

### What breaks it

- `@html` with a `script` element, or an inline `onclick="..."` written into raw HTML. Use `on:click`, which compiles to data the runtime reads.
- A `style` attribute, including one written by `style:width={...}`, is inline style. `style-src` without `'unsafe-inline'` blocks it. Use classes, or allow attributes alone with `"style-src-attr": ["'unsafe-inline'"]`, which still blocks `style` elements.
- `render()` in a hand-written Elysia route has no page file, so its component styles are inlined in production too. Prefer pages under `app/pages` when you use a strict `style-src`.
