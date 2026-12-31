# 0449: Gaps after DevTools, test utilities and auto-imports

**Status:** open, 2026-12-30. What 0440 to 0448 leave for later, so nothing is silently missing.

- **Client state is not live in the panel.** Client roots show the state the server rendered (`data-w-state`);
  persisted stores show their saved value. Showing current signal values needs a hook in the browser runtime, whose
  size is an exact benchmark (0343, 0365). Proposal: a dev-only runtime build with an inspection hook.
- **No opt-out flag** for the panel (`whippet dev --no-devtools`). It costs nothing in production; add the flag if
  someone needs a dev server without it.
- **Open in editor** relies on `$VISUAL`/`$EDITOR` through `Bun.openInEditor`; there is no line number from the
  component tree yet (components have no source line in the trace).
- **`.md` files** get no auto-imports (0446).
- **Language server completion** does not yet offer auto-imported names; hover, definitions and types work.
- **Coverage:** `bunfig.toml` ignores `**/test/**` for coverage, which also hides `src/test/` (the test utilities).
  Their tests run and pass; renaming the folder would change the entry point's file layout, so it is left as is.
- **`callAction` bindings** must be passed explicitly; reading form fields from the rendered page is not done.
