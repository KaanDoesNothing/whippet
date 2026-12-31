---
title: Combobox
description: "Combobox from the shadcn/ui port, on the UI kit's accessible combobox."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Combobox.whip
---

`Combobox` is a text field with a list that filters as you type, on the UI kit's [Combobox](/ui/combobox).

::Sample(name="shadcn/Combobox")

::ShadcnDemo(label="Combobox example")
  ::Example

Add it to your app with `whippet ui add combobox`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Options come from `options`, or from `source`, a same-origin URL answering `?q=` with JSON. The choice is submitted as `name` and sent in a `valuechange` event: `Combobox(on:valuechange={...})`, or `bind:value={framework}` to keep it in your state ([decision 0671](/contributing/decisions)).

## Keyboard

| Key | Does |
| --- | ---- |
| Down and Up arrows | Open the list and move through it. |
| Enter | Chooses the active option. |
| Escape | Closes the list, then clears the field. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id`, `label` | `string` | required | `label="Country"` |
| `options` | `readonly { value, label }[]` | `[]` | `options={countries}` |
| `name`, `source`, `placeholder` | `string \| null` | `null` | `source="/api/countries"` |
| `value` | `string` | `""` | `value="se"` |
| `class` | `string` | `""` | `class="w-full"` |
