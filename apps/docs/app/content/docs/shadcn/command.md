---
title: Command
description: "CommandDialog from the shadcn/ui port, on the UI kit's command palette."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Command.whip
---

`CommandDialog` is a command menu in a dialog, opened with Ctrl+K (Cmd+K) or its button, on the UI kit's [command palette](/ui/command-palette).

::Sample(name="shadcn/Command")

::ShadcnDemo(label="Command example")
  ::Example

Add it to your app with `whippet ui add command`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Items with `href` navigate; the others send a `paletteselect` event with the item's id, for `on:paletteselect` on the call.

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
| `items` | `readonly { id, label, href?, group?, keywords? }[]` | required | `items={commands}` |
| `label`, `placeholder` | `string` | `"Search"`, ... | `label="Commands"` |
| `button` | `boolean` | `true` | `button={false}` |

## Limits

- Only the dialog form: shadcn/ui's inline `Command` list is not ported yet ([decision 0669](/contributing/decisions)).
