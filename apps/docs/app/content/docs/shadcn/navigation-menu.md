---
title: NavigationMenu
description: "NavigationMenu from the shadcn/ui port: a site's main links, with panels of links."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/NavigationMenu.whip
---

`NavigationMenu` is a site's main navigation. An item with `links` is a button that opens a panel of them (WAI-ARIA disclosure navigation).

::Sample(name="shadcn/NavigationMenu")

::ShadcnDemo(label="NavigationMenu example")
  ::Example

Add it to your app with `whippet ui add navigation-menu`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Escape closes the open panel with focus back on its button; moving focus or the pointer away closes it too.
- `current` marks the page's link with `aria-current="page"`.

## Keyboard

| Key | Does |
| --- | ---- |
| Enter, Space | Open or close a panel. |
| Escape | Close the panel. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id`, `label` | `string` | required | `label="Product"` |
| `items` | `{ label, href?, links? }[]` | required | see above |
| `current` | `string \| null` | `null` | `current="/docs"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
