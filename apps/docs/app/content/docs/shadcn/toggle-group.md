---
title: ToggleGroup
description: "ToggleGroup from the shadcn/ui port: a toolbar of toggles."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/ToggleGroup.whip
---

`ToggleGroup` is a toolbar of toggles, written as `ToggleGroupItem(value="...")` parts: with `type="single"` at most one is pressed, with `multiple` any number. An item's content is its label; give an icon-only item an `aria-label`.

::Sample(name="shadcn/ToggleGroup")

::ShadcnDemo(label="ToggleGroup example")
  ::Example

Add it to your app with `whippet ui add toggle-group`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- It follows the WAI-ARIA toolbar pattern: one item is in the tab order, the arrow keys move between them.
- `value` lists the pressed items and is bindable ([decision 0671](/contributing/decisions)).

## Keyboard

| Key | Does |
| --- | ---- |
| Left, Right, Up, Down | Move between the items. |
| Home, End | Go to the first or the last item. |
| Enter, Space | Press or release the item. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id`, `label` | `string` | required | `label="Alignment"` |
| `items` | `{ value, label, ariaLabel?, disabled? }[]`, before the parts | `[]` | `items={[{ value: "b", label: "B" }]}` |
| `type` | `"single" \| "multiple"` | `"single"` | `type="multiple"` |
| `value` | `string[]` | `[]` | `bind:value={align}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
