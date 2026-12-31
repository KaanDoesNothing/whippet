---
title: Keyboard shortcuts
description: "Key combinations in on: (on:keydown.window.mod.k), data-shortcut for the ? help dialog, and shortcut() for scripts; single keys wait while the visitor types."
imports:
  Snippet: ../../../components/Snippet.whip
---

Key names in `on:` combine: `on:keydown.window.mod.k` runs on Ctrl+K, or Cmd+K on a Mac. Add `data-shortcut="Search"` to the element, and the shortcut appears in a help dialog that `?` opens. Single-key shortcuts such as `h` wait while the visitor types in a field.

::Snippet(file="examples/helpers/app/components/Tools.whip")

## How it works

- **Combinations.** Every key modifier of an `on:` handler must be held: `mod.shift.k` is Ctrl+Shift+K. `mod` is Cmd on Apple platforms and Ctrl elsewhere; `ctrl`, `alt`, `shift` and `meta` mean those keys everywhere. Keys are named as in [events and bindings](/reference/events-and-bindings): `k`, `slash`, `question`, `escape`, `arrow-down`.
- **The help dialog.** `@whippetHead` links a small script on pages whose HTML has a `data-shortcut`. It gives those elements `aria-keyshortcuts` (such as `Control+K`) and opens a modal list of the page's shortcuts on `?`, with the platform's key names (`Ctrl K` or `⌘ K`). Escape closes it, and focus goes back.
- **While typing.** A `data-shortcut` handler whose keys have no `mod`, `ctrl`, `alt` or `meta` does not run while the focus is in a text field, a select or editable content, so an `h` typed in a field stays text. `?` never opens the help while typing either.
- **Scripts.** `shortcut("slash", "Search", run)` from `whippet-lang/client` registers a shortcut from a script of your own and lists it in the same dialog. It returns a function that removes it.

## Options

`shortcut(keys, label, run, options)`:

| Option        | Type      | Default | Example                 |
| ------------- | --------- | ------- | ----------------------- |
| `whileTyping` | `boolean` | `false` | `{ whileTyping: true }` |

`keys` uses the `on:` names joined with dots, such as `"mod.k"` or `"g"`.

## Limits

- `data-shortcut` labels every window key handler of its element; put shortcuts with different labels on different elements.
- Elements that a live update adds get `aria-keyshortcuts` at the next page load or swap.
- Browsers keep some combinations for themselves (Ctrl+W, Ctrl+T); choose others.
