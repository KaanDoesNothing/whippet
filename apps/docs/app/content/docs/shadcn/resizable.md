---
title: Resizable
description: "Resizable from the shadcn/ui port: panels with handles that the pointer and the keyboard move."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Resizable.whip
---

`ResizablePanelGroup` lays out `ResizablePanel`s with a `ResizableHandle` between each pair, which the pointer drags and the keyboard moves.

::Sample(name="shadcn/Resizable")

::ShadcnDemo(label="Resizable example")
  ::Example

Add it to your app with `whippet ui add resizable`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- The handle is a focusable separator (WAI-ARIA window splitter); its `value` is the panel before it, in percent of the two panels, and bindable.
- Sizes are classes on the server and CSSOM in the browser, so a strict `style-src` holds.
- Panels and handles are the group's parts: it renders them, and gives each handle the `aria-orientation` of its line, `vertical` between panels side by side and `horizontal` between stacked ones ([decision 0691](/contributing/decisions)).

## Keyboard

| Key | Does |
| --- | ---- |
| Left, Right (Up, Down when vertical) | Move by 5%, with Shift by 10%. |
| Home, End | Go to `min` or `max`. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `direction` (group) | `"horizontal" \| "vertical"` | `"horizontal"` | `direction="vertical"` |
| `defaultSize` (panel) | a share in percent | `50` | `defaultSize={30}` |
| `value`, `min`, `max` (handle) | `number` | `50`, `10`, `90` | `value={30}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
