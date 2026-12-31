---
title: Form
description: "Form parts from the shadcn/ui port, for fields checked by defineForm."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Form.whip
---

`FormField` and its parts label a field, describe it and show its message from [defineForm](/guides/forms), with the ARIA wiring shadcn/ui's Form sets up.

::Sample(name="shadcn/Form")

::ShadcnDemo(label="Form example")
  ::Example

Add it to your app with `whippet ui add form`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `FormField` renders `FormItem` with `FormLabel`, your control, `FormDescription` and `FormMessage`. The control's id is `name`; list `<name>-description` and `<name>-message` in its `aria-describedby`, and set `aria-invalid` when `error` is set.
- `error` comes from `defineForm`: `errors.<field>` in a live action, or the messages of a refused post read with `form.submitted()`. `examples/shadcn` has both.
- The parts work on their own too: `FormItem`, `FormLabel(for invalid)`, `FormDescription(for)` and `FormMessage(for message)`.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `name`, `label` | `string` | required | `name="email"` |
| `description`, `error` | `string \| null` | `null` | `error={errors.email ?? null}` |
| `class` | `string` | `""` | `class="w-full"` |
