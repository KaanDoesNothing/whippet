---
title: Icons
description: "Icon from whippet-lang/icons inlines SVG from an installed Iconify set at build time: accessible by default, currentColor, no JavaScript."
imports:
  Snippet: ../../../components/Snippet.whip
---

`Icon` from `whippet-lang/icons` puts an icon into the page as inline `<svg>`. Icons come from the Iconify icon sets, installed as packages, and are inlined when the template compiles: a misspelled name is a compile error with the closest name as suggestion, only the icons a template uses are in its module, and nothing runs in the browser.

::Snippet(file="examples/site/app/components/ThemeToggle.whip")

Install the sets you use, for example `bun add -d @iconify-json/lucide`. Every set on [icones.js.org](https://icones.js.org) has a package named `@iconify-json/<set>`.

## How it works

The `whippet-lang/bun` loader finds every `Icon(...)` of a template that imports it, looks each `name` up in the installed set (aliases included), reports problems at the attribute, and adds the icons' SVG to the compiled module. At render time `Icon` writes:

```html
<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" focusable="false" aria-hidden="true">
  <path fill="none" stroke="currentColor" d="…" />
</svg>
```

- **Size.** `1em` by default, the size of the text around it. `size={20}` is 20 pixels; a string such as `"1.5rem"` is used as it is.
- **Colour.** Icon sets draw with `currentColor`, so an icon takes the text colour: set it with a class or `color` in CSS.
- **Accessibility.** An icon next to text is decoration: `aria-hidden="true"` hides it from screen readers. An icon that stands alone, such as an icon-only link, needs `label`: it then gets `role="img"` and that `aria-label`.

## Options

| Prop    | Type                   | Default          | Example              |
| ------- | ---------------------- | ---------------- | -------------------- |
| `name`  | `string`, in quotes    | required         | `"lucide:check"`     |
| `size`  | `number` or CSS length | `"1em"`          | `{20}`, `"1.5rem"`   |
| `label` | `string`               | none, decorative | `"Settings"`         |
| `class` | `string`               | none             | `"text-amber-600"`   |

## Errors

- [WHIP3020](/errors/whip3020): the set has no icon of that name (the message suggests the closest one), or the set is not installed (the message gives the install command).
- [WHIP3021](/errors/whip3021): the name is an expression. An icon that depends on data needs one `Icon` per name inside `@if` or `@match`.

## Security

An icon's SVG comes from a package you installed, like your code, and is inlined as it is. `label` and `class` are escaped, and `size` must be a number or a CSS length.

## Limits

- `whippet check` does not look names up; the loader (`whippet dev`, `whippet build`, tests) does.
- Markdown pages cannot use `Icon` yet.
- A folder of your own SVG files is not a set; import an SVG file as an image instead (see [Images and assets](/guides/images-and-assets)).
