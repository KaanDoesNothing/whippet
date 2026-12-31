# 0465: `colorMode` store and helpers in `whippet-lang/client`

**Status:** accepted, 2026-12-30. Part of [0464](0464-color-mode-without-a-flash.md).

## Decision

- **`colorMode`**, a store (0009) with `{ preference: "system" | "light" | "dark", value: "light" | "dark" }`, used
  with a `store colorMode` line in `@client`. Handlers cannot call imported functions (WHIP3010), so assigning a
  field is the API: `colorMode.preference = "dark"` switches the page; assigning `value` alone means that mode.
  Its description carries `kind: "color-mode"` and the name `whippet:color-mode`, which `store()` refuses, so no
  user store can share its instance. The runtime (`stores.ts`) binds such an instance to the page
  (`color-mode-store.ts`): it starts from what the head script set, applies changes, follows `setColorMode()` calls
  (an event on `document`) and the system's changes while the preference is `"system"`.
- **`setColorMode(preference)`, `toggleColorMode()`, `currentColorMode()`** for plain scripts, such as the docs
  site's. Server-safe: they do nothing without a document.

The server renders with `{ preference: "system", value: "light" }`, as stores always render their initial value.

## Not chosen

- **A `useColorMode()` hook:** conventions rule out `useX`; stores are how browser state is shared.
- **Persisting through the store's `persist` option:** the head script must read the same key before any runtime
  loads, so the binding writes `localStorage` itself under `storageKey`.
