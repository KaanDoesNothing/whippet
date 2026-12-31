---
title: Checkbox
description: "Checkbox from the shadcn/ui port: a native checkbox in the theme."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Checkbox.whip
---

`Checkbox` is a native `<input type="checkbox">` in the theme, so it submits with its form, works without a script and keeps the browser's keyboard support.

::Sample(name="shadcn/Checkbox")

::ShadcnDemo(label="Checkbox example")
  ::Example

Add it to your app with `whippet ui add checkbox`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Attributes such as `id`, `name`, `value`, `required` and `aria-invalid` go on the input. For `bind:checked`, write the input yourself with the classes of `Checkbox.whip`, which you own after `whippet ui add`.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `checked` | `boolean` | `false` | `checked={true}` |
| `disabled` | `boolean` | `false` | `disabled={true}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
