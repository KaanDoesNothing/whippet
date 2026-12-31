# 0478: Vite as an optional peer dependency

**Status:** accepted, 2026-12-30. Item 7 of [0013](0013-nuxt-parity-scope.md) (Vite support).

## Decision

`vite` `^8.0.0` is an optional peer dependency of `whippet-lang`: only `whippet-lang/vite` and `vite: true` need it,
and both import it lazily (`await import("vite")`) or for types only. The repository has `vite` `^8.4.6` as a root dev
dependency for the tests, and `examples/vite-app` has it as its own dev dependency, like a real app.

No Vite plugins are added: Whippet's styles keep using its own preprocessors
([0153](0153-preprocessors-and-style-errors.md)), and types are stripped by Bun. A project's own Vite plugins apply to
the browser scripts with `vite: true`.
