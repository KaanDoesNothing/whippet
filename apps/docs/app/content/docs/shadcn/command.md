---
title: Command
description: "CommandDialog from the shadcn/ui port, on the UI kit's command palette."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Command.whip
---

`CommandDialog` is a command menu in a dialog, opened with Ctrl+K (Cmd+K) or its button, on the UI kit's [command palette](/ui/command-palette). Its items are `CommandGroup(heading="...")`, `CommandItem` and `CommandSeparator` parts, as in shadcn/ui.

::Sample(name="shadcn/Command")

::ShadcnDemo(label="Command example")
  ::Example

Add it to your app with `whippet ui add command`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Items with `href` navigate; the others send a `paletteselect` event with the item's `value` (its text when not given), for `on:paletteselect` on the call.
- The search matches an item's text and its `keywords`.

## Keyboard

| Key | Does |
| --- | ---- |
| Ctrl+K, Cmd+K | Opens and closes it. |
| Down and Up arrows | Move through the matching items. |
| Enter | Runs the active item. |
| Escape | Closes it; focus returns. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id` | `string` | required | `id="command"` |
| `items` | `readonly { id, label, href?, group?, keywords? }[]`, before the parts | `[]` | `items={commands}` |
| `label`, `placeholder` | `string` | `"Search"`, ... | `label="Commands"` |
| `button` | `boolean` | `true` | `button={false}` |

## Limits

- `CommandDialog` is the command menu in a dialog; `Command` is the same list inline on the page, with `on:commandselect`, and an item's own `on:select` ([decision 0675](/contributing/decisions)).
- The palette shows each item's text only, and an item's `on:select` does not fire in the dialog: listen with `on:paletteselect` ([decision 0691](/contributing/decisions)).
