---
title: Dropdown menu
description: "DropdownMenu from whippet-lang/ui: a menu button with links and actions, arrow keys, type-ahead and a menuselect event."
imports:
  Demo: ../../../components/Demo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/ui/DropdownMenu.whip
---

`DropdownMenu` is a button that opens a short list of actions or links. Choosing an action sends a `menuselect` event; a link simply navigates.

::Sample(name="ui/DropdownMenu")

::Demo(label="Dropdown menu example")
  ::Example

## How it works

- It follows the [WAI-ARIA menu button pattern](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/): the button says it has a menu and whether it is open, and focus moves into the menu when it opens.
- An item with `href` is a link. Any other item is a button: choosing it closes the menu, puts focus back on the button and sends `menuselect`, whose `detail` is the item's `value` (its `label` when it has none). Handle it on an element around the menu, for example to call an action: `div(on:menuselect={archive($event.detail)})`.
- A disabled item can still be reached with the keyboard, so people know it exists, but does nothing.

## Keyboard

| Key                    | Does                                                           |
| ---------------------- | -------------------------------------------------------------- |
| Enter, Space, Down     | On the button: opens the menu on the first item.               |
| Up                     | On the button: opens the menu on the last item.                |
| Down and Up arrows     | Next and previous item, wrapping.                              |
| Home, End              | First and last item.                                           |
| A letter               | The next item that starts with it.                             |
| Enter                  | Chooses the item.                                              |
| Escape                 | Closes the menu and returns focus to the button.               |
| Tab                    | Closes the menu and moves on. A click outside closes it too.   |

## Options

| Prop    | Type                                                                          | Default  | Example                                |
| ------- | ----------------------------------------------------------------------------- | -------- | -------------------------------------- |
| `id`    | `string`                                                                      | required | `id="file-actions"`                    |
| `label` | `string`                                                                      | required | `label="Actions"`                      |
| `items` | `readonly { label: string, value?: string, href?: string, disabled?: boolean }[]` | required | `items={[{ label: "Delete", value: "delete" }]}` |

## Limits

- Menus open below the button, aligned with its start. Nested submenus are not supported.
