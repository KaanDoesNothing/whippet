---
title: Command palette
description: "CommandPalette from whippet-lang/ui: Ctrl+K or Cmd+K opens a search over pages and actions, with arrow keys and a paletteselect event."
imports:
  Demo: ../../../components/Demo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/ui/CommandPalette.whip
---

`CommandPalette` opens a search box over the pages and actions you pass in. Ctrl+K (Cmd+K on a Mac) or its button opens it; Enter goes to a page or runs an action.

::Sample(name="ui/CommandPalette")

::Demo(label="Command palette example")
  ::Example

## How it works

- The shortcut is a [keyboard shortcut](/guides/keyboard-shortcuts) like your own: it is listed in the `?` help dialog with the right keys for the platform.
- The palette is a modal dialog: focus moves into the search field, the page behind is inert, and Escape closes it with focus back where it was.
- The field is a [combobox](/ui/combobox): typing keeps the items whose label, group or keywords contain the text. An item with `href` navigates. Any other item sends `paletteselect` with its `id`; handle it on an element around the palette.
- A `paletteopen` event on `window` opens it from other code.

## Keyboard

| Key                    | Does                                         |
| ---------------------- | -------------------------------------------- |
| Ctrl+K, Cmd+K          | Opens or closes the palette.                 |
| Down and Up arrows     | Next and previous matching item, wrapping.   |
| Ctrl+Home, Ctrl+End    | First and last matching item.                |
| Enter                  | Runs the active item, or the first match.    |
| Escape                 | Closes the palette.                          |

## Options

| Prop          | Type                                                                                    | Default                       | Example                     |
| ------------- | --------------------------------------------------------------------------------------- | ----------------------------- | --------------------------- |
| `id`          | `string`                                                                                | required                      | `id="commands"`             |
| `items`       | `readonly { id: string, label: string, href?: string, group?: string, keywords?: string }[]` | required                 | `items={commands}`          |
| `label`       | `string`                                                                                | `"Search"`                    | `label="Search the docs"`   |
| `placeholder` | `string`                                                                                | `"Type a command or search"`  | `placeholder="Go to…"`      |
| `button`      | `boolean`                                                                               | `true`                        | `button={false}`            |

## Limits

- One palette per page: two would both answer Ctrl+K.
- Items are matched by substring, not fuzzy search.
