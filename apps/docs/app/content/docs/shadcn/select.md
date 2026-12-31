---
title: Select
description: "Select from the shadcn/ui port: a native select in the theme."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Select.whip
---

`Select` is a native `<select>` in the theme (shadcn/ui's NativeSelect): the platform's own list, keyboard and screen reader support on every device.

::Sample(name="shadcn/Select")

::ShadcnDemo(label="Select example")
  ::Example

Add it to your app with `whippet ui add select`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Put `SelectItem` and `SelectGroup` calls, or plain `option` elements, in it. For a list that filters as you type, use [Combobox](/shadcn/combobox).
- `Select(bind:value={plan})` binds the native select ([decision 0671](/contributing/decisions)).

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `size` | `"sm" \| "default"` | `"default"` | `size="sm"` |
| `value`, `selected`, `disabled` (SelectItem) | `string`, `boolean` | required, `false` | `value="apple"` |
| `label` (SelectGroup) | `string` | required | `label="Fruits"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |

## Limits

- The open list is drawn by the browser, so it is not themed. shadcn/ui's Radix Select draws its own; the native one is more accessible on phones.
