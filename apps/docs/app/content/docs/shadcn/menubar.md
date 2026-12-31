---
title: Menubar
description: "Menubar from the shadcn/ui port: a row of menus, as in a desktop app."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Menubar.whip
---

`Menubar` is a row of menus (WAI-ARIA menubar pattern). Each menu is a `MenubarMenu(label="...")` part whose content is the [dropdown menu](/shadcn/dropdown-menu)'s parts.

::Sample(name="shadcn/Menubar")

::ShadcnDemo(label="Menubar example")
  ::Example

Add it to your app with `whippet ui add menubar`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Only one menu is in the tab order; Left and Right move between menus, and move the open menu along with them.
- Events from every menu reach `on:menuselect`, `on:checkedchange` and `on:radiochange` on the call ([decision 0671](/contributing/decisions)).

## Keyboard

| Key | Does |
| --- | ---- |
| Left, Right | Move to the previous or next menu. |
| Home, End | Go to the first or the last menu. |
| Enter, Space, Down | Open the menu. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id`, `label` | `string` | required | `label="Application"` |
| `menus` | `{ label, items }[]`, before the `MenubarMenu` parts | `[]` | `menus={[{ label: "File", items }]}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
