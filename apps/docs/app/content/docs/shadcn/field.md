---
title: Field
description: "Field from the shadcn/ui port: labels, controls, descriptions and errors laid out together."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Field.whip
---

`Field` and its parts lay out a form: `FieldSet` and `FieldLegend` around related fields, `FieldGroup` to stack them, and in each `Field` a `FieldLabel`, the control, a `FieldDescription` and a `FieldError`.

::Sample(name="shadcn/Field")

::ShadcnDemo(label="Field example")
  ::Example

Add it to your app with `whippet ui add field`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `FieldError` writes nothing without errors, and a list for several; pass `errors.email` from a live action or `defineForm`.
- `orientation="responsive"` stacks a field only where its `FieldGroup` is narrow (a container query).

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `orientation` (Field) | `"vertical" \| "horizontal" \| "responsive"` | `"vertical"` | `orientation="horizontal"` |
| `invalid` (Field) | `boolean` | `false` | `invalid={errors.email !== undefined}` |
| `errors` (FieldError) | `(string \| null \| undefined)[]` | `[]` | `errors={[errors.email]}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
