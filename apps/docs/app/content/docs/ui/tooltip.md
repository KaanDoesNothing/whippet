---
title: Tooltip
description: "Tooltip from whippet-lang/ui: a short description of a button, on hover and keyboard focus, hidden with Escape."
imports:
  Demo: ../../../components/Demo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/ui/Tooltip.whip
---

`Tooltip` renders a button with a short text that describes it. The text shows when the pointer rests on the button or the keyboard focuses it.

::Sample(name="ui/Tooltip")

::Demo(label="Tooltip example")
  ::Example

## How it works

- It follows the [WAI-ARIA tooltip pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tooltip/): the button is described by the text (`aria-describedby`), so screen readers read it after the button's name.
- It shows on hover after 300 ms, and on keyboard focus at once. The pointer can move onto the text without it disappearing, and Escape hides it until the pointer or focus comes back (WCAG 1.4.13).
- With `href`, the trigger is a link instead of a button.

## Keyboard

| Key    | Does                                   |
| ------ | -------------------------------------- |
| Tab    | Focusing the button shows the text.    |
| Escape | Hides the text.                        |

## Options

| Prop   | Type             | Default  | Example                        |
| ------ | ---------------- | -------- | ------------------------------ |
| `id`   | `string`         | required | `id="copy-tip"` (the text's id) |
| `text` | `string`         | required | `text="Copies the link"`       |
| `href` | `string \| null` | `null`   | `href="/help"`                 |

The content under `Tooltip` is the button's label.

## Limits

- The label should be text or an icon with text: the tooltip's own browser code owns everything inside it, so put no handlers there.
- The text is plain and short. For links or controls on top of the page, use a [popover](/ui/popover).
