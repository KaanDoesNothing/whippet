---
title: Dropdown menu
description: "DropdownMenu from the shadcn/ui port, on the UI kit's accessible menu button."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/DropdownMenu.whip
---

`DropdownMenu` is a button that opens a menu (WAI-ARIA menu button). Its entries are parts written in its content, as in shadcn/ui: `DropdownMenuItem`, `DropdownMenuCheckboxItem`, `DropdownMenuRadioGroup` with `DropdownMenuRadioItem`, `DropdownMenuLabel`, `DropdownMenuSeparator`, `DropdownMenuGroup` and `DropdownMenuSub` with `DropdownMenuSubTrigger` and `DropdownMenuSubContent` ([compound components](/reference/composition#compound-components-children-and-children-expr)).

::Sample(name="shadcn/DropdownMenu")

::ShadcnDemo(label="Dropdown menu example")
  ::Example

Add it to your app with `whippet ui add dropdown-menu`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Each part sends its own events: `on:select` on an item receives its `value`, `bind:checked` follows a checkbox item, `bind:value` a radio group. Links navigate.
- `on:menuselect` on the menu receives the value of any plain item that is chosen.
- The entries can also be given as data in `items`, which come before the parts: `{ label, value?, href?, shortcut?, disabled? }`, `{ type: "checkbox" | "radio" | "label" | "separator" | "sub", ... }`. Listed checkbox and radio entries send `checkedchange` and `radiochange` from the menu ([decision 0691](/contributing/decisions)).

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
| `items` | menu entries | `[]` | `items={[{ label: "Edit" }]}` |
| `align` | `"start" \| "end"` | `"start"` | `align="end"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |

| Part | Props | Example |
| ---- | ----- | ------- |
| `DropdownMenuItem` | `value`, `href`, `shortcut`, `disabled`, `variant` | `DropdownMenuItem(value="edit" on:select={edit()}) Edit` |
| `DropdownMenuCheckboxItem` | `checked` (bindable), `shortcut`, `disabled` | `DropdownMenuCheckboxItem(bind:checked={bar}) Status bar` |
| `DropdownMenuRadioGroup`, `DropdownMenuRadioItem` | `value` (bindable on the group) | `DropdownMenuRadioGroup(bind:value={side})` |
| `DropdownMenuSub`, `-SubTrigger`, `-SubContent` | `disabled` on the trigger | see [decision 0691](/contributing/decisions) |

## Limits

- One level of submenus; a submenu's content lists items, not groups ([decision 0691](/contributing/decisions)).
