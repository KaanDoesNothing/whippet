---
title: Dialog
description: "Dialog from the shadcn/ui port: a modal on the browser's <dialog>, opened by invoker commands or bound to your state."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Dialog.whip
---

`Dialog` is a modal dialog. `DialogTrigger` opens it and `DialogClose` closes it, through the browser's invoker commands, so no script runs.

::Sample(name="shadcn/Dialog")

::ShadcnDemo(label="Dialog example")
  ::Example

Add it to your app with `whippet ui add dialog`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `open` is bindable: `bind:open={x}` opens and closes it from your state, and `x` follows when the visitor closes it; `on:openchange` hears both ([decision 0671](/contributing/decisions)).
- It is the browser's modal `<dialog>`, as in the [WAI-ARIA dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/): focus moves in, the page behind is inert, Escape or a click on the backdrop closes it, and focus returns to the trigger.
- `title` and `description` write the header. For your own, use `DialogHeader`, `DialogTitle` and `DialogDescription` with `for` set to the dialog's id, and set `hasDescription` on the dialog.
- `open={true}` shows it when the page or a live update renders it, so an action can open it.

## Keyboard

| Key | Does |
| --- | ---- |
| Tab | Moves between the dialog's controls; the page behind is inert. |
| Escape | Closes it; focus returns to the trigger. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id` | `string` | required | `id="edit"` |
| `title`, `description` | `string \| null` | `null` | `title="Edit profile"` |
| `open` | `boolean` | `false` | `open={editing}` |
| `showCloseButton` | `boolean` | `true` | `showCloseButton={false}` |
| `for` (Trigger, Close, Title, Description) | `string` | required | `for="edit"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
