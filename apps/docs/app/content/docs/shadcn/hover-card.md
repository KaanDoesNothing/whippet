---
title: HoverCard
description: "HoverCard from the shadcn/ui port: a preview of a link, shown on hover and focus."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/HoverCard.whip
---

`HoverCard` is a link with a card that previews where it leads, shown while the pointer rests on it or keyboard focus is on it.

::Sample(name="shadcn/HoverCard")

::ShadcnDemo(label="HoverCard example")
  ::Example

Add it to your app with `whippet ui add hover-card`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- The card is a preview, hidden from assistive technology: the link must make sense without it.
- Escape hides it until the pointer or focus leaves (WCAG 1.4.13).

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `href`, `label` | `string` | required | `label="@whippet"` |
| `align` | `"start" \| "center" \| "end"` | `"center"` | `align="start"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |

## Limits

- The card's content is text: links inside it would be out of reach of the keyboard.
