---
title: Toggle
description: "Toggle from the shadcn/ui port: a button that stays pressed."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Toggle.whip
---

`Toggle` is a two-state button with `aria-pressed`, in the classes of `toggleVariants()`.

::Sample(name="shadcn/Toggle")

::ShadcnDemo(label="Toggle example")
  ::Example

Add it to your app with `whippet ui add toggle`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `pressed` is bindable, and `on:pressedchange` hears every change ([decision 0671](/contributing/decisions)).
- Name it with its text or `aria-label`.

## Keyboard

| Key | Does |
| --- | ---- |
| Enter, Space | Press or release it. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `pressed` | `boolean` | `false` | `bind:pressed={bold}` |
| `variant` | `"default" \| "outline"` | `"default"` | `variant="outline"` |
| `size` | `"default" \| "sm" \| "lg"` | `"default"` | `size="sm"` |
| `disabled` | `boolean` | `false` | `disabled={true}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
