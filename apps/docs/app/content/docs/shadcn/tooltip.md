---
title: Tooltip
description: "Tooltip from the shadcn/ui port, on the UI kit's accessible tooltip."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Tooltip.whip
---

`Tooltip` describes a button on hover and focus, on the UI kit's [Tooltip](/ui/tooltip).

::Sample(name="shadcn/Tooltip")

::ShadcnDemo(label="Tooltip example")
  ::Example

Add it to your app with `whippet ui add tooltip`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- The content you pass is the button's label, so keep it to text and icons; `content` is its description.

## Keyboard

| Key | Does |
| --- | ---- |
| Tab | Focusing the button shows the tooltip. |
| Escape | Hides it. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id`, `content` | `string` | required | `content="Add to library"` |
| `href` | `string \| null` | `null` | `href="/library"` |
