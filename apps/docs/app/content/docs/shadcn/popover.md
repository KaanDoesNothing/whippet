---
title: Popover
description: "Popover from the shadcn/ui port, on the browser's popover attribute."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Popover.whip
---

`Popover` is a button and a panel next to it, on the UI kit's [Popover](/ui/popover): the browser's `popover` attribute, with no script.

::Sample(name="shadcn/Popover")

::ShadcnDemo(label="Popover example")
  ::Example

Add it to your app with `whippet ui add popover`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- A click outside closes it; it sits next to its button where the browser supports anchor positioning.

## Keyboard

| Key | Does |
| --- | ---- |
| Enter, Space | Open it from the button. |
| Escape | Closes it; focus returns to the button. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id`, `label` | `string` | required | `label="Open"` |
| `title` | `string \| null` | `null` | `title="Dimensions"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
