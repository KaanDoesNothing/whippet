---
title: Card
description: "Card from the shadcn/ui port: a surface with a header, an action, content and a footer."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Card.whip
---

`Card` is a bordered surface. Put `CardHeader` (with `CardTitle`, `CardDescription` and an optional `CardAction`), `CardContent` and `CardFooter` in it.

::Sample(name="shadcn/Card")

::ShadcnDemo(label="Card example")
  ::Example

Add it to your app with `whippet ui add card`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Each part is a `div` with shadcn/ui's classes and a `data-slot` attribute, which the header's grid uses to place `CardAction`.
- `CardTitle` is a `div`, as in shadcn/ui; give it `level` to make it a heading for assistive technology, which keeps the page's outline right.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `level` (CardTitle) | `1` to `6`, or `null` | `null` | `level={2}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
