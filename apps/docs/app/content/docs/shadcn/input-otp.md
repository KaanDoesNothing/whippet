---
title: InputOTP
description: "InputOTP from the shadcn/ui port: a one-time code field drawn as slots."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/InputOTP.whip
---

`InputOTP` is one real input drawn as separate slots, so pasting, the codes a phone suggests, the keyboard and screen readers all work as in any field.

::Sample(name="shadcn/InputOTP")

::ShadcnDemo(label="InputOTP example")
  ::Example

Add it to your app with `whippet ui add input-otp`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `value` is bindable and `complete` is sent once every slot is filled ([decision 0671](/contributing/decisions)); with `name` it is submitted with the form.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id`, `label` | `string` | required | `label="Code"` |
| `length` | `number` | `6` | `length={4}` |
| `groups` | `number[] \| null` | one group | `groups={[3, 3]}` |
| `pattern` | `"digits" \| "alphanumeric"` | `"digits"` | `pattern="alphanumeric"` |
| `value` | `string` | `""` | `bind:value={code}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
