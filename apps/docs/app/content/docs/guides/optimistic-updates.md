---
title: Optimistic updates and Undo
description: "Show a change before the server answers with pending(action, ...args), roll it back when the server refuses, and delay destructive actions behind an Undo toast with .undo."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

A live action takes a round trip to the server. For small, likely changes, such as ticking a task, the page can show the result at once and correct itself if the server says no. Give `pending()` the action's arguments to ask about one call, and write the expected result in the template. For destructive actions, add `.undo` to the handler: the action waits a few seconds behind an Undo toast.

The todo example's `/helpers/tasks` page does both:

::Snippet(file="examples/todo/app/components/helpers/Tasks.whip")

- `checked={pending(toggle, task.id) ? !task.done : task.done}` flips the checkbox and the label's `.done` class the moment the box is clicked.
- `show={!pending(remove, task.id)}` hides the row as soon as **Remove** is pressed, and for as long as Undo is offered.
- `on:click.undo={remove(task.id)}` shows "Removed Water the plants." with an **Undo** button for five seconds, then sends `remove`.

## How it works

1. `pending(toggle, task.id)` is browser code: it runs in the browser and updates whenever the component's calls change. It is true while a call of `toggle` with exactly these arguments waits, runs or offers Undo. On the server it is `false`, so the first render shows the real value.
2. **The server accepts:** its new HTML arrives and the call stops being pending in the same moment, before the browser paints. The page shows the server's value, which is the one it already showed.
3. **The server refuses or fails:** a `fail()` morphs the unchanged state back, an error shows the usual message, and either way the call is no longer pending, so the expression returns to the server's value. Nothing needs to be undone by hand.
4. With `.undo`, the call counts as pending from the click. The toast is announced by screen readers and pauses while the pointer or the focus is on it. **Undo** cancels the call; nothing reaches the server. Dismissing the toast, or the time running out, sends it. Hiding the tab or leaving the page sends it at once.
5. When a keyboard user removed a row, the button they pressed disappeared with it, so focus moves to **Undo** instead of falling to the page. After Undo, focus returns to the button.

Give all the action's arguments, in order: they are compared as JSON with the call's.

## Options

| Write | Effect |
| --- | --- |
| `pending(action, ...args)` | True while a call of `action` with these arguments waits, runs or offers Undo. |
| `on:click.undo={...}` | Waits five seconds with an Undo toast before sending the action. |
| `on:click.undo.10s={...}` | The same, for ten seconds. Whole seconds (`s`) or milliseconds (`ms`). |
| `data-undo="Task removed."` | The toast's text, on the element with the handler. Default "Done.". |
| `data-undo-label="Restore"` | The button's text. Default "Undo" in the page's language. |

::Callout(title="Use show, not hidden" tone="tip")
  A stylesheet's `display` (for example `li { display: flex }`) wins over the `hidden` attribute. `show={...}` hides the element in a way the page's styles cannot override.

## Limits

- Only what the template can compute shows early. A new row from a form appears when the server answers.
- Two quick clicks on one checkbox are two pending calls; the box shows one flip until both answer, then the server's value.
- An action behind Undo is sent after the window, so actions started later may reach the server first.
- `.undo` works on a handler that only calls the action. Keep the element with `.undo` in the page's first render (hide it with `show` if needed), so the page loads the helper script.
- Undo is kept in the page only. Where a deletion must be recoverable later, or must not be lost if the browser closes during the window, keep a soft delete (a `deletedAt` column) and an `undo` action on the server instead.
