---
title: Accordion
description: "Accordion from the shadcn/ui port, on the UI kit's accessible Accordion."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Accordion.whip
---

`Accordion` is a stack of sections that open and close, on the UI kit's [Accordion](/ui/accordion).

::Sample(name="shadcn/Accordion")

::ShadcnDemo(label="Accordion example")
  ::Example

Add it to your app with `whippet ui add accordion`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- With `type="single"` opening one item closes the others; `multiple` lets several stay open.

## Keyboard

| Key | Does |
| --- | ---- |
| Enter, Space | Opens or closes the focused section. |
| Down and Up arrows | Next and previous section header. |
| Home, End | First and last header. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id` | `string` | required | `id="faq"` |
| `type` | `"single" \| "multiple"` | `"single"` | `type="multiple"` |
| `value`, `title` (AccordionItem) | `string` | required | `title="Shipping"` |
| `open`, `level` (AccordionItem) | `boolean`, `number` | `false`, `3` | `open={true}` |
| `class` | `string` | `""` | `class="w-full"` |
