---
title: Alert
description: "Alert from the shadcn/ui port: a callout with a title and a description."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Alert.whip
---

`Alert` is a callout with an optional icon, `AlertTitle` and `AlertDescription`.

::Sample(name="shadcn/Alert")

::ShadcnDemo(label="Alert example")
  ::Example

Add it to your app with `whippet ui add alert`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- It has `role="alert"`, as in shadcn/ui, which interrupts screen readers: render it when something happens. Pass `role="status"` for a message that is there from the start.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `variant` | `"default" \| "destructive"` | `"default"` | `variant="destructive"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
