---
title: Drawer
description: "Drawer from the shadcn/ui port: a panel that slides up from the bottom."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Drawer.whip
---

`Drawer` is a panel with a handle that slides in from the bottom (or another `direction`), for short tasks on small screens.

::Sample(name="shadcn/Drawer")

::ShadcnDemo(label="Drawer example")
  ::Example

Add it to your app with `whippet ui add drawer`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `open` is bindable: `bind:open={x}` opens and closes it from your state, and `x` follows when the visitor closes it; `on:openchange` hears both ([decision 0671](/contributing/decisions)).
- It is a modal `<dialog>` like [Sheet](/shadcn/sheet), with rounded corners and a handle when it comes from the bottom.

## Keyboard

| Key | Does |
| --- | ---- |
| Escape | Closes it; focus returns to the trigger. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id` | `string` | required | `id="goal"` |
| `direction` | `"top" \| "right" \| "bottom" \| "left"` | `"bottom"` | `direction="right"` |
| `title`, `description` | `string \| null` | `null` | `title="Move goal"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |

## Limits

- It is not dragged to close, as shadcn/ui's (vaul) drawer is; it closes with Escape, a click outside or a close button.
