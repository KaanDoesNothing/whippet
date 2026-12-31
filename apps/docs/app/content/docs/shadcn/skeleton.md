---
title: Skeleton
description: "Skeleton from the shadcn/ui port: pulsing placeholder shapes."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Skeleton.whip
---

`Skeleton` is one pulsing shape that stands in for content while it loads. Size it with classes.

::Sample(name="shadcn/Skeleton")

::ShadcnDemo(label="Skeleton example")
  ::Example

Add it to your app with `whippet ui add skeleton`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Shapes are hidden from assistive technology; say what is loading once, nearby, as the `role="status"` above does.
- The pulse stops under reduced motion. The UI kit's [Skeleton](/ui/skeleton) draws whole placeholder blocks with their status text.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
