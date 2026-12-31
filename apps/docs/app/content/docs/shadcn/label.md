---
title: Label
description: "Label from the shadcn/ui port: a label that dims with its disabled control."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Label.whip
---

`Label` names a control. `for` is the control's id.

::Sample(name="shadcn/Label")

::ShadcnDemo(label="Label example")
  ::Example

Add it to your app with `whippet ui add label`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `for` is read as `htmlFor` inside the component, because `for` is a reserved word in JavaScript ([decision 0651](/contributing/decisions)). Callers write `for` as on any label.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `for` | `string \| null` | `null` | `for="email"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
