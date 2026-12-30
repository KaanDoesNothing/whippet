# 0262: Typing client code in shadows

**Status:** accepted, 2026-12-30. Replaces the remaining loose parts of [0052](0052-server-and-client-in-shadows.md).

- **`$event`** is typed by the event's name: a handler is `$$on("click", async ($event) => { … })`, where
  `$event` is `HTMLElementEventMap["click"]` (`MouseEvent`); with `.window` it is `$$onWindow`, using
  `WindowEventMap`. Any other name is a custom event, such as one sent with `dispatch()`, and stays
  `CustomEvent<any>`: the template cannot know its detail (`AdminLayout`'s `$event.detail.message`).
- **Client state** keeps 0052's `let name = $$state<T>(init)`, so handlers may assign it and its declared type is
  checked; it is declared after `@server`, as the compiled module computes it.
- **Bindings** are checked in every component (no longer only live ones): `bind:value` takes text, a number, `null`
  or `undefined`, `bind:checked` a boolean.
- **Stores:** each `store name` line becomes `$$store(name)`, whose parameter is `Store<object>` from
  `whippet-lang/client` (the runtime's `store()` returns it). Anything else is reported at the name as **WHIP5005**.
  The shadow imports `whippet-lang/client` only when the file has a `store` line.
- Where code runs, captures and the rules of 0261 are analysis, not types; the shadow does not model them.

The admin example passes `whippet check` with no problems.
