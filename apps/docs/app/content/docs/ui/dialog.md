---
title: Dialog and drawer
description: "Dialog and Drawer from whippet-lang/ui: modal dialogs and side panels opened by buttons, with focus moved in and back, and no script."
imports:
  Demo: ../../../components/Demo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/ui/Dialog.whip
---

`Dialog` is a modal dialog with a title, a close button, your content and an optional footer. `Drawer` is the same dialog as a panel along one edge of the screen.

::Sample(name="ui/Dialog")

::Demo(label="Dialog and drawer example")
  ::Example

## How it works

- They are the browser's own `<dialog>`, opened with `showModal()`, as in the [WAI-ARIA dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/): focus moves in, the rest of the page is inert, Escape or a click on the backdrop closes it, and focus returns to the button that opened it.
- Buttons open and close it with invoker commands, so there is no script: `label` renders an opening button, and any button with `commandfor` set to the dialog's id and `command="show-modal"` opens it too. A button with `command="close"` closes it, like the `Cancel` in the footer above.
- With `open={true}` the dialog is shown when the page or a live update renders it, so an action of a live component can open it.
- A drawer's `side` is `start` or `end`, which follow the writing direction, or `bottom`.

## Keyboard

| Key       | Does                                         |
| --------- | -------------------------------------------- |
| Tab       | Moves between the dialog's controls only.    |
| Escape    | Closes it; focus returns to the opener.      |

## Options

| Prop          | Type                             | Default  | Example                          |
| ------------- | -------------------------------- | -------- | -------------------------------- |
| `id`          | `string`                         | required | `id="rename-file"`               |
| `title`       | `string`                         | required | `title="Rename file"`            |
| `label`       | `string \| null`                 | `null`   | `label="Rename"`                 |
| `description` | `string \| null`                 | `null`   | `description="Choose a name."`   |
| `open`        | `boolean`                        | `false`  | `open={showRename}`              |
| `side`        | `"start" \| "end" \| "bottom"`   | `"end"`  | `side="start"` (Drawer only)     |

`@slot footer` holds the footer's buttons.

## Limits

- Invoker commands are recent: older browsers show the button but do not open the dialog. The `open` prop works everywhere the runtime does.
