---
title: AspectRatio
description: "AspectRatio from the shadcn/ui port: content in a box of a fixed ratio."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/AspectRatio.whip
---

`AspectRatio` keeps its content at a ratio such as 16:9, with CSS `aspect-ratio` and no script.

::Sample(name="shadcn/AspectRatio")

::ShadcnDemo(label="AspectRatio example")
  ::Example

Add it to your app with `whippet ui add aspect-ratio`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- The ratios are classes, so the server writes no `style` attribute and a strict `style-src` holds ([decision 0674](/contributing/decisions)).

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `ratio` | `"1/1"`, `"4/3"`, `"3/2"`, `"16/9"`, `"21/9"`, `"2/3"`, `"3/4"`, `"9/16"` | `"16/9"` | `ratio="4/3"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
