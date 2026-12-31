---
title: Separator
description: "Separator from the shadcn/ui port: a horizontal or vertical line."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Separator.whip
---

`Separator` is a thin line between content. It is decorative by default, as in shadcn/ui.

::Sample(name="shadcn/Separator")

::ShadcnDemo(label="Separator example")
  ::Example

Add it to your app with `whippet ui add separator`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Decorative separators have `role="none"`; `decorative={false}` makes it a `separator` with its orientation.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `orientation` | `"horizontal" \| "vertical"` | `"horizontal"` | `orientation="vertical"` |
| `decorative` | `boolean` | `true` | `decorative={false}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
