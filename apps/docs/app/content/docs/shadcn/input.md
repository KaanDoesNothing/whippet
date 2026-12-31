---
title: Input
description: "Input from the shadcn/ui port: a text field in the theme, with bind:value on the call."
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
- `Input(bind:value={form.email})` binds the field, in a live or a client component ([decision 0671](/contributing/decisions)). `inputVariants()` gives any other element the same classes.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `type` | `string` | `"text"` | `type="email"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
