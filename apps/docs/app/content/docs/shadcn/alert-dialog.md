---
title: Alert dialog
description: "AlertDialog from the shadcn/ui port: a modal question that needs an answer."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/AlertDialog.whip
---

`AlertDialog` asks a question that needs an answer, such as a confirmation before deleting. Unlike `Dialog`, a click outside does not close it.

::Sample(name="shadcn/AlertDialog")

::ShadcnDemo(label="Alert dialog example")
  ::Example

Add it to your app with `whippet ui add alert-dialog`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `open` is bindable: `bind:open={x}` opens and closes it from your state, and `x` follows when the visitor closes it; `on:openchange` hears both ([decision 0671](/contributing/decisions)).
- It has `role="alertdialog"`, and `AlertDialogCancel` takes the focus when it opens, so a quick Enter never confirms by accident.
- `AlertDialogAction` closes the dialog and its click bubbles. To run a live action, put a `form(method="dialog" on:submit={remove()})` in the dialog and give the action `type="submit"`, as `examples/shadcn` does.

## Keyboard

| Key | Does |
| --- | ---- |
| Tab | Moves between the answers. |
| Escape | Cancels; focus returns to the trigger. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id` | `string` | required | `id="delete"` |
| `size` | `"default" \| "sm"` | `"default"` | `size="sm"` |
| `open` | `boolean` | `false` | `open={asking}` |
| `type` (AlertDialogAction) | `"button" \| "submit"` | `"button"` | `type="submit"` |
| `for` (parts) | `string` | required | `for="delete"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
