---
title: Chart
description: "Chart from the shadcn/ui port: bar, line and area charts drawn by the server as SVG."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Chart.whip
---

`Chart` draws bars, lines or areas as SVG on the server, in the theme's chart colors, with a legend. No script and no chart library.

::Sample(name="shadcn/Chart")

::ShadcnDemo(label="Chart example")
  ::Example

Add it to your app with `whippet ui add chart`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- The SVG is one named image; the numbers are in a table for assistive technology, and for everyone with `showTable`.
- Colors are `--chart-1` to `--chart-5`: `whippet ui add chart` adds them to your stylesheet when it lacks them.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `title` | `string` | required | `title="Visitors"` |
| `type` | `"bar" \| "line" \| "area"` | `"bar"` | `type="line"` |
| `data`, `index`, `series` | rows, the category key, `{ key, label }[]` | required | see above |
| `showTable` | `boolean` | `false` | `showTable={true}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |

## Limits

- No tooltips: the table carries the exact numbers.
