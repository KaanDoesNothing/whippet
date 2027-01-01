---
title: Color mode
description: "Light and dark mode without a flash, under a strict Content-Security-Policy: the colorMode option, the colorMode store and setColorMode."
imports:
  Snippet: ../../../components/Snippet.whip
---

`colorMode: true` gives a site light and dark mode that follows the visitor's system, remembers the visitor's own choice, and never paints a page in the wrong mode first. It needs no inline script, so it works under a strict Content-Security-Policy (`script-src 'self'`).

::Snippet(file="framework/config-color-mode.ts")

The simplest toggle is a plain button with `data-color-toggle`. The color mode script that is already on every page switches the mode when it is clicked, so a page that needs nothing else in the browser loads no browser runtime for it:

::Snippet(file="examples/magazine/app/components/ThemeToggle.whip")

A toggle that is part of a component with other browser state names the `colorMode` store from `whippet-lang/client` in `@client` and assigns `colorMode.preference`:

::Snippet(file="examples/site/app/components/ThemeToggle.whip")

Style each mode from the class on `<html>`, as in `:root.dark { background: #0f172a; }`. With Tailwind, make `dark:` use it: `@custom-variant dark (&:where(.dark, .dark *));`.

## How it works

`@whippetHead` links a small script, `/_whippet/color-mode.<hash>.js`, without `async` or `defer`. The browser runs it before it paints the body: it reads the visitor's choice from `localStorage`, else asks `prefers-color-scheme`, puts `light` or `dark` on `<html>` (a class, or `data-theme`), sets `color-scheme`, and records the choice in `data-w-color-preference`. The script is about 1 kB (600 bytes compressed) and has a hash in its name, so it is cached for good and costs nothing after the first page. Its settings travel as `data-w-color-*` attributes on the tag.

### Toggles without the runtime

The same script handles clicks on any element with `data-color-toggle`:

- `data-color-toggle` alone switches between light and dark; `data-color-toggle="light"`, `"dark"` or `"system"` chooses that mode, for a switcher with three buttons.
- The choice is saved like the store's, and the store of any `@client` component on the page hears of it.
- Every such element gets `aria-pressed`: a bare toggle is pressed in dark mode, a named one while its mode is the visitor's preference. The script sets it when the document is parsed, after each change (the store's too) and after smooth navigation, so write `aria-pressed="false"` in the markup for the moment before.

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
- Without JavaScript, the page follows the system only if your CSS also uses `@media (prefers-color-scheme: dark)`, and a `data-color-toggle` button does nothing; hide it with CSS under `@media (scripting: none)` if that matters.
- A `data-color-toggle` button's `aria-pressed` follows the mode, not the system's changes while the preference is `"system"`; the store does follow them.
