---
title: Progress
description: "Progress from the shadcn/ui port: a progress bar on the native <progress>."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Progress.whip
---

`Progress` shows how far a task is, on the native `<progress>` element styled through its parts.

::Sample(name="shadcn/Progress")

::ShadcnDemo(label="Progress example")
  ::Example

Add it to your app with `whippet ui add progress`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- It needs no `style` attribute, so it works under a strict Content Security Policy. `value={null}` shows a busy bar.
- Name it with `aria-label` or a `Label`.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `value` | `number \| null` | `null` | `value={60}` |
| `max` | `number` | `100` | `max={1}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
