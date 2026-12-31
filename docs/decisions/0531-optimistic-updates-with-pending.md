# 0531: Optimistic updates are `pending(action, ...args)`

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0530](0530-app-helpers-script.md).

## Decision

`pending()` takes the action's arguments after its name: `pending(toggle, todo.id)` is true while a call of
`toggle` with exactly these arguments (`todo.id`) is waiting, running, held offline or offering Undo (0532, 0536). An optimistic update is
a template expression that shows the expected result while that call is pending:

```whip
input(type="checkbox" checked={pending(toggle, todo.id) ? !todo.done : todo.done} on:change={toggle(todo.id)})
li(show={!pending(remove, todo.id)})
```

- **Applied at once:** the expression is browser code (it mentions `pending`), so it updates in the same task as
  the click, before the request leaves.
- **Rolled back for free:** when the server refuses (`fail()`, which morphs the unchanged state back) or fails (an
  error or no answer), the call is no longer pending and the expression falls back to the server's value. The
  usual message says what went wrong.
- **Reconciled with the morph:** on success the morph brings the server's new value and the call stops being
  pending in the same task, before the browser paints, so nothing flickers.
- **Works with the queue:** a call counts from the click until its answer, including while it waits behind
  earlier calls of the same component or offline (0536).

Arguments are compared as JSON, all of them: the runtime keeps one counter per action and one per action with its
arguments (`toggle[3]`), which is what kept its share small (0530). Matching a prefix of the arguments was considered
and left out for size. On the server the call is `false`, as `pending()` always was.

## Why not a call option or an `optimistic` block

- `toggle(todo.id, { optimistic: … })` would mix an option into the action's arguments, which the server validates
  against the action's `t` schemas, and it still needs a way to write the change.
- An `optimistic` block of client statements would need the browser to change server state, which it never holds
  (only the signed snapshot), or to change client state that the next morph does not know how to reset.
- `pending()` was already the reactive "is this running?" built-in. One more optional argument covers single rows
  of a list, adds no keyword and needs no new error codes: a non-action first argument is still WHIP3012.

## Details

- `checked` from browser code also sets the `checked` property: a clicked checkbox no longer follows its attribute,
  and the rollback must uncheck it.
- `disabled={pending(save)}` keeps its `data-w-pending` form; with arguments the value is ordinary browser code.
- `hidden={…}` loses to a stylesheet's `display`; the guide uses `show={!pending(remove, todo.id)}`, which the
  runtime stylesheet hides with `!important` (0271).

## Limits

- Two quick clicks on one checkbox are two pending calls: the expression shows one flip until both answer.
- Only what the template can compute from captured values and `pending` can be shown early. A new row from a form
  appears when the server answers.
