---
title: Color mode
description: "Light and dark mode without a flash, under a strict Content-Security-Policy: the colorMode option, the colorMode store and setColorMode."
imports:
  Snippet: ../../../components/Snippet.whip
---

`colorMode: true` gives a site light and dark mode that follows the visitor's system, remembers the visitor's own choice, and never paints a page in the wrong mode first. It needs no inline script, so it works under a strict Content-Security-Policy (`script-src 'self'`).

::Snippet(file="framework/config-color-mode.ts")

A toggle names the `colorMode` store from `whippet-lang/client` in `@client` and assigns `colorMode.preference`:

::Snippet(file="examples/site/app/components/ThemeToggle.whip")

Style each mode from the class on `<html>`, as in `:root.dark { background: #0f172a; }`. With Tailwind, make `dark:` use it: `@custom-variant dark (&:where(.dark, .dark *));`.

## How it works

`@whippetHead` links a small script, `/_whippet/color-mode.<hash>.js`, without `async` or `defer`. The browser runs it before it paints the body: it reads the visitor's choice from `localStorage`, else asks `prefers-color-scheme`, puts `light` or `dark` on `<html>` (a class, or `data-theme`), sets `color-scheme`, and records the choice in `data-w-color-preference`. The script is about 600 bytes and has a hash in its name, so it is cached for good and costs nothing after the first page. Its settings travel as `data-w-color-*` attributes on the tag.

The page itself is the same for every visitor, so it can be prerendered and cached. Smooth navigation keeps the mode when it swaps pages.

### In browser code

- **The store.** `colorMode.value` is `"light"` or `"dark"`; `colorMode.preference` is `"system"`, `"light"` or `"dark"`. Assigning `preference` switches the page and saves the choice, and a change of the system's mode updates `value` while the preference is `"system"`. The server renders with `{ preference: "system", value: "light" }`; the browser fills in the real values when the page loads.
- **Scripts.** `setColorMode("dark")`, `toggleColorMode()` and `currentColorMode()` from `whippet-lang/client` do the same in a script of your own.

## Options

| Option       | Type                            | Default                | Example        |
| ------------ | ------------------------------- | ---------------------- | -------------- |
| `default`    | `"system"`, `"light"`, `"dark"` | `"system"`             | `"dark"`       |
| `storageKey` | `string`                        | `"whippet-color-mode"` | `"theme"`      |
| `attribute`  | `"class"`, `"data-theme"`       | `"class"`              | `"data-theme"` |

## Security

The script is a file from the site's own origin, so `script-src 'self'` allows it without `'unsafe-inline'`, a nonce or a hash. It sets the colour scheme through the CSSOM, which `style-src` does not restrict.

## Limits

- Text that depends on the store is rendered for light mode and corrected when the page loads. Use `show` rather than `@if` for it, as with other stores.
- Without JavaScript, the page follows the system only if your CSS also uses `@media (prefers-color-scheme: dark)`.
