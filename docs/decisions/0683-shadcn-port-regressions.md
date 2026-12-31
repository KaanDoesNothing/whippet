# 0683: Fixes for regressions from the events, owners and dynamic tags work

**Status:** accepted, 2026-12-31. Follows [0671](0671-events-and-bindings-on-calls.md),
[0672](0672-content-keeps-its-owner.md) and [0673](0673-dynamic-tags.md).

The e2e suite and the benchmarks were not run on the branch that brought 0671 to 0682, because the benchmark step
failed first in CI. Running them found five problems. Each is fixed in the product. One test changes, because 0671
changed the behaviour it checked on purpose.

## 1. A modal dialog that still carries `hidden` opens invisible

Since 0671, `show` on a modal dialog opens and closes it and no longer writes `hidden`. The runtime also stopped
removing `hidden`. Markup rendered before 0671, or written by hand (the runtime fixture of the todo example), still
has `hidden` on the closed dialog. `showModal()` then opened a dialog that `[hidden] { display: none }` kept out of
the layout, so it took no focus and Escape did nothing.

**Decision:** when `show` opens a modal dialog, the runtime removes any `hidden` on it first. When `show` closes
it, the runtime only calls `close()`. It still never adds `hidden`.

The animations example's test expected `hidden` on a closed modal. That expectation described the old behaviour. It
now checks that the dialog is not visible and has no `hidden`. The guides say that `show` on a modal opens and
closes it instead of writing `hidden`.

## 2. A live update reset values the visitor had typed into client state

0671 compares a client root's `data-w-state` after a live update with the state the server rendered last time.
When a value differs, the server changed it, and the client state takes the new value. The last state was kept as
the parsed object. That object is also what `reactive()` wraps as the root's state (when the module has no
`state` function), so it changed with every keystroke. After any live update, every value the visitor had changed
looked like a server change and was reset to the server's value. In the test, a typed note was cleared.

**Decision:** keep the attribute's text instead, and parse it again only when it differs from the new text. That
is also cheaper: when the text is unchanged, the comparison stops there.

## 3. `{expr}(attrs)` in a client-rendered block did not read the client scope

The rewrite for client-rendered blocks (0501) turned every piece of code into browser code, except the tag
expression of `{expr}(attrs)` that 0673 added. `{el}(...)` with client state `el` compiled to `$wt.tag((el))`, and
the browser threw a `ReferenceError`.

**Decision:** the tag expression is treated like any attribute value: rewritten (`$$s.state.el`), with its server
values captured. The server's first render still reads the initial value.

## 4. Every render paid for the depth and the route

0672 made each component's render build its context with two object spreads, and each render method declared
`$$d` and `$$p`. Rendering `examples/admin/views/Login.whip` went from about 100 ns to 167 ns on the same machine,
measured back to back. `bench:check` flagged it as 84% slower against the baseline.

**Decision:** the context is a plain object literal, with or without a depth. Only a page's context, which has a
route, is still built with a spread. A render method declares `$$d` and `$$p` only when its code reads them. A static component pays nothing for event
forwarding or content owners. Login renders in about 100 ns again, the same as before 0672.

## Rejected

- **Adding `hidden` back to modal dialogs.** 0671 removed it for a reason: an invoker command
  (`command="show-modal"`) opens the dialog before the state catches up, and `hidden` kept it invisible meanwhile.
- **Changing the todo fixture to match the new markup.** Pages that were rendered or cached before an upgrade have
  the old markup, so the runtime has to handle it. The fixture now covers that case.
