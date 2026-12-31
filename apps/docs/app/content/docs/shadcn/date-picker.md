---
title: DatePicker
description: "DatePicker from the shadcn/ui port: a button that opens a calendar in a popover."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/DatePicker.whip
---

`DatePicker` is a button showing the chosen day that opens a [Calendar](/shadcn/calendar) in the browser's popover. Choosing a day closes it.

::Sample(name="shadcn/DatePicker")

::ShadcnDemo(label="DatePicker example")
  ::Example

Add it to your app with `whippet ui add date-picker`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Escape and a click outside close the popover, and focus returns to the button.
- With `name` the day is submitted with the form; `value` is bindable ([decision 0671](/contributing/decisions)).

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id`, `label` | `string` | required | `label="Due date"` |
| `value` | `string \| null` | `null` | `bind:value={due}` |
| `name` | `string \| null` | `null` | `name="due"` |
| `placeholder` | `string` | `"Pick a date"` | `placeholder="Any day"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
