---
title: Dropdown menu
description: "DropdownMenu from the shadcn/ui port, on the UI kit's accessible menu button."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/DropdownMenu.whip
---

`DropdownMenu` is a button that opens a menu, on the UI kit's [DropdownMenu](/ui/dropdown-menu). Links navigate; other items send a `menuselect` event, which `on:menuselect={...}` on the call receives with the item's value in `$event.detail` ([decision 0671](/contributing/decisions)).

::Sample(name="shadcn/DropdownMenu")

::ShadcnDemo(label="Dropdown menu example")
  ::Example

Add it to your app with `whippet ui add dropdown-menu`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Items come from `items`, as in the UI kit, because content passed to a component with browser code would run in its scope ([decision 0521](/contributing/decisions)).

## Keyboard

| Key | Does |
| --- | ---- |
| Enter, Space, Down arrow | Open the menu on its first item. |
| Up arrow | Opens it on its last item. |
| Arrow keys, Home, End, a letter | Move between items. |
| Escape | Closes it; focus returns to the button. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id`, `label` | `string` | required | `label="Actions"` |
| `items` | `readonly { label, value?, href?, disabled? }[]` | required | `items={[{ label: "Edit" }]}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |

## Limits

- One level of submenus. Items are given as data (`items`), not as nested calls, because the menu's keyboard needs them together ([decision 0675](/contributing/decisions)).
