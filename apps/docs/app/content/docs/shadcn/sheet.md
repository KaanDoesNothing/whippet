---
title: Sheet
description: "Sheet from the shadcn/ui port: a dialog along one edge of the screen."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Sheet.whip
---

`Sheet` is a dialog that slides in from one edge: `top`, `right`, `bottom` or `left`.

::Sample(name="shadcn/Sheet")

::ShadcnDemo(label="Sheet example")
  ::Example

Add it to your app with `whippet ui add sheet`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `open` is bindable: `bind:open={x}` opens and closes it from your state, and `x` follows when the visitor closes it; `on:openchange` hears both ([decision 0671](/contributing/decisions)).
- It behaves like [Dialog](/shadcn/dialog): a modal `<dialog>` opened by invoker commands. The side is physical, as in shadcn/ui.

## Keyboard

| Key | Does |
| --- | ---- |
| Tab | Moves between the sheet's controls. |
| Escape | Closes it; focus returns to the trigger. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id` | `string` | required | `id="filters"` |
| `side` | `"top" \| "right" \| "bottom" \| "left"` | `"right"` | `side="left"` |
| `title`, `description` | `string \| null` | `null` | `title="Filters"` |
| `open`, `showCloseButton` | `boolean` | `false`, `true` | `open={true}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
