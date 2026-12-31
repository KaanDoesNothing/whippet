---
title: Textarea
description: "Textarea from the shadcn/ui port: a multi-line field that grows with its content."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Textarea.whip
---

`Textarea` is a multi-line text field that grows with what is typed, where the browser supports `field-sizing`.

::Sample(name="shadcn/Textarea")

::ShadcnDemo(label="Textarea example")
  ::Example

Add it to your app with `whippet ui add textarea`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `value` becomes its text. For `bind:value`, write the element with `textareaVariants()`.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `value` | `string` | `""` | `value="Hello"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
