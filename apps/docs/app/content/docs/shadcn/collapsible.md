---
title: Collapsible
description: "Collapsible from the shadcn/ui port: content that a trigger shows and hides, on <details>."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Collapsible.whip
---

`Collapsible` shows and hides its `CollapsibleContent` when its `CollapsibleTrigger` is pressed. It is the browser's `<details>`, so it works without a script and the page's search finds the hidden text.

::Sample(name="shadcn/Collapsible")

::ShadcnDemo(label="Collapsible example")
  ::Example

Add it to your app with `whippet ui add collapsible`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `CollapsibleTrigger` must be the first child: it is the `<summary>`.
- `open` is bindable: `bind:open={x}`, and `on:openchange` hears the visitor's toggles ([decision 0671](/contributing/decisions)).

## Keyboard

| Key | Does |
| --- | ---- |
| Enter, Space | Toggle it from the trigger. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `open` | `boolean` | `false` | `bind:open={showMore}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
