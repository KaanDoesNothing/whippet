---
title: Badge
description: "Badge from the shadcn/ui port: a small label in six variants."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Badge.whip
---

`Badge` is a small label, such as a status or a count. With `href` it is a link.

::Sample(name="shadcn/Badge")

::ShadcnDemo(label="Badge example")
  ::Example

Add it to your app with `whippet ui add badge`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `variant` is `default`, `secondary`, `destructive`, `outline`, `ghost` or `link`; the classes come from `badgeVariants()`.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `variant` | see above | `"default"` | `variant="outline"` |
| `href` | `string \| null` | `null` | `href="/inbox"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
