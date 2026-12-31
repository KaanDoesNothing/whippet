---
title: "@style: component styles"
description: "@style, its languages and global, how scoping rewrites selectors, the compiled result and errors."
imports:
  Compiled: ../../../components/Compiled.whip
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

::Sample(name="styles/Card")

`@style` holds the component's CSS. It is scoped to the component by default and compiled with the template.

## Syntax

`@style [css|scss|sass|less] [global]`, followed by an indented stylesheet. It is the last section before the markup. `css` is the default language. `global` turns scoping off. `@style scoped` is an error whose suggestion is to remove it: scoping is the default.

## Behaviour

Every element the component writes gets an attribute named after the component, and every selector requires it:

::Output(name="styles/Card")

`:global(...)` is written out without the attribute. `@keyframes` names get the component's suffix, and the section's `animation` declarations follow them. The stylesheet reaches the page through `@whippetHead`, once per page, however often the component renders.

## Compiled result

The module carries the scoped CSS and the attribute. The page's stylesheet collects it; nothing is injected at runtime.

::Compiled(name="styles/Card")

## Edge cases

- `{` in a stylesheet is CSS, not an interpolation. Writing `color: {accent}` is [WHIP4002](/errors/whip4002): put dynamic values on the element, with `style:width="{percent}%"` or a custom property.
- A child component's elements belong to the child. Style them from outside with a class, a custom property or `:global(...)`.
- `:root`, `html` and `body` are never scoped.

## Errors

| Code | When |
| --- | --- |
| [WHIP3006](/errors/whip3006) | The stylesheet, or a preprocessor, reports an error |
| [WHIP3007](/errors/whip3007) | `scss`, `sass` or `less` without the package installed |
| [WHIP4002](/errors/whip4002) | An interpolation inside `@style` |

See [styles](/guides/styles) for preprocessors, PostCSS and Tailwind CSS.
