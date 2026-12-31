---
title: Popover
description: "Popover from whippet-lang/ui: a button and a panel on top of the page, built on the browser's popover attribute, with no script."
imports:
  Demo: ../../../components/Demo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/ui/Popover.whip
---

`Popover` is a button that opens a small panel on top of the page, for settings or details that do not need a whole dialog. The page behind stays usable.

::Sample(name="ui/Popover")

::Demo(label="Popover example")
  ::Example

## How it works

- The panel uses the browser's `popover` attribute: the button opens and closes it, Escape or a click outside closes it, and focus returns to the button. It needs no script.
- The panel is a non-modal dialog, labelled by `title` (or by the button without one). It sits next to the button where the browser supports anchor positioning, flipping when there is no room; elsewhere it is centered.

## Keyboard

| Key          | Does                                     |
| ------------ | ---------------------------------------- |
| Enter, Space | On the button: opens or closes it.       |
| Tab          | Moves into the panel's content.          |
| Escape       | Closes it and returns focus to the button. |

## Options

| Prop    | Type             | Default  | Example                  |
| ------- | ---------------- | -------- | ------------------------ |
| `id`    | `string`         | required | `id="view-options"`      |
| `label` | `string`         | required | `label="View options"`   |
| `title` | `string \| null` | `null`   | `title="View options"`   |

## Limits

- Browsers without the popover attribute show the button only.
