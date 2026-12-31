---
title: ContextMenu
description: "ContextMenu from the shadcn/ui port: a menu that a right click opens on an area."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/ContextMenu.whip
---

`ContextMenu` opens a menu where the pointer is when the area is right-clicked or long-pressed. The area is its content; its entries are the [dropdown menu](/shadcn/dropdown-menu)'s parts, written in the same content, and its events are the dropdown menu's.

::Sample(name="shadcn/ContextMenu")

::ShadcnDemo(label="ContextMenu example")
  ::Example

Add it to your app with `whippet ui add context-menu`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- The area takes focus, so the keyboard opens the menu too, at the area's corner.
- `on:menuselect` on the call receives the chosen value ([decision 0671](/contributing/decisions)).

## Keyboard

| Key | Does |
| --- | ---- |
| Shift+F10, Menu key | Open the menu from the area. |
| Escape | Close it. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id`, `label` | `string` | required | `label="Canvas"` |
| `items` | menu entries | `[]` | see the dropdown menu |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
