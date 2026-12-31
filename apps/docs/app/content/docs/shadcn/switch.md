---
title: Switch
description: "Switch from the shadcn/ui port: an on and off switch on a native checkbox."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Switch.whip
---

`Switch` is an on and off control: a native checkbox with `role="switch"`, so Space toggles it and it submits with its form.

::Sample(name="shadcn/Switch")

::ShadcnDemo(label="Switch example")
  ::Example

Add it to your app with `whippet ui add switch`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- The thumb is a sibling the stylesheet moves with `peer-checked`; no script runs.

## Keyboard

| Key | Does |
| --- | ---- |
| Space | Toggles it. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `checked`, `disabled` | `boolean` | `false` | `checked={true}` |
| `size` | `"sm" \| "default"` | `"default"` | `size="sm"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
