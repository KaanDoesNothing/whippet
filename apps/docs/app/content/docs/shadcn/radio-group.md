---
title: Radio group
description: "RadioGroup from the shadcn/ui port: native radio buttons in a group."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/RadioGroup.whip
---

`RadioGroup` holds `RadioGroupItem` calls, which are native radio buttons with the same `name`, so the arrow keys move between them and the choice submits with the form.

::Sample(name="shadcn/RadioGroup")

::ShadcnDemo(label="Radio group example")
  ::Example

Add it to your app with `whippet ui add radio-group`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Name the group with `aria-label` or `aria-labelledby`.

## Keyboard

| Key | Does |
| --- | ---- |
| Arrow keys | Move to the next or previous radio and choose it. |
| Tab | Moves into and out of the group. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `name`, `value` (RadioGroupItem) | `string` | required | `name="plan" value="pro"` |
| `checked`, `disabled` | `boolean` | `false` | `checked={true}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
