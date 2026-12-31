---
title: ScrollArea
description: "ScrollArea from the shadcn/ui port: a region that scrolls on its own, with thin scrollbars."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/ScrollArea.whip
---

`ScrollArea` is a region with its own scrolling and thin scrollbars in the theme's colors. It is the browser's scrolling, so touch, the wheel and the keyboard all work.

::Sample(name="shadcn/ScrollArea")

::ShadcnDemo(label="ScrollArea example")
  ::Example

Add it to your app with `whippet ui add scroll-area`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- It takes focus, so the arrow keys scroll it, and `label` names the region for assistive technology.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `label` | `string` | required | `label="Tags"` |
| `orientation` | `"vertical" \| "horizontal" \| "both"` | `"vertical"` | `orientation="horizontal"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
