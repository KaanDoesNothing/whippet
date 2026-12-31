---
title: Tabs
description: "Tabs from the shadcn/ui port, on the UI kit's accessible Tabs."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Tabs.whip
---

`Tabs` shows one panel at a time under a row of tabs. It is the UI kit's [Tabs](/ui/tabs) in the theme: the server renders the right panel, and arrow keys switch in the browser.

::Sample(name="shadcn/Tabs")

::ShadcnDemo(label="Tabs example")
  ::Example

Add it to your app with `whippet ui add tabs`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `tabs` lists the triggers; each panel is a `TabsContent` with `tabs` set to the Tabs' id and `value` to its tab's id, in the same order.

## Keyboard

| Key | Does |
| --- | ---- |
| Right and Left arrows | Next and previous tab, wrapping. |
| Home, End | First and last tab. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id`, `label` | `string` | required | `label="Account"` |
| `tabs` | `readonly { id, label }[]` | required | `tabs={[{ id: "a", label: "A" }]}` |
| `defaultValue` | `string \| null` | the first tab | `defaultValue="password"` |
| `orientation` | `"horizontal" \| "vertical"` | `"horizontal"` | `orientation="vertical"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
