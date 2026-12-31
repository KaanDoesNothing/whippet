---
title: Carousel
description: "Carousel from the shadcn/ui port: slides in a row on the browser's scroll snapping."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Carousel.whip
---

`Carousel` shows `CarouselItem` slides in a row that touch, the wheel and the keyboard scroll, with previous and next buttons. It uses the browser's scroll snapping instead of a script library.

::Sample(name="shadcn/Carousel")

::ShadcnDemo(label="Carousel example")
  ::Example

Add it to your app with `whippet ui add carousel`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- It never rotates on its own (WAI-ARIA carousel pattern); the buttons are disabled at the ends.
- `class="basis-1/3"` on the items shows three at once.

## Keyboard

| Key | Does |
| --- | ---- |
| Left, Right (Up, Down when vertical) | Previous or next view. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id`, `label` | `string` | required | `label="Photos"` |
| `orientation` | `"horizontal" \| "vertical"` | `"horizontal"` | `orientation="vertical"` |
| `controls` | `boolean` | `true` | `controls={false}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
