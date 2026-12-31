---
title: Input
description: "Input from the shadcn/ui port: a text field, and inputVariants() for fields with bind:value."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Input.whip
---

`Input` is a text field. Its attributes (`name`, `id`, `value`, `placeholder`, `aria-invalid`, ...) go on the `<input>`.

::Sample(name="shadcn/Input")

::ShadcnDemo(label="Input example")
  ::Example

Add it to your app with `whippet ui add input`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `aria-invalid="true"` turns the border and ring destructive.
- `bind:value` belongs to an element, not a component call. In a live or client component, write the element with `inputVariants()` from `./input-variants` (or `whippet-lang/ui/shadcn/input-variants`): `input(class={inputVariants()} bind:value={form.email})`.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `type` | `string` | `"text"` | `type="email"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
