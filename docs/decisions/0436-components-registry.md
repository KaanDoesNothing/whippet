# 0436: A components registry for auto-imports

**Status:** accepted, 2026-12-30. Coordinates with the auto-imports work of item 4 of 0013.

Modules call `addComponentsDir(dir, { prefix? })`, and every layer's `app/components` folder is added
automatically, base first. `componentsDirs(root)` from `whippet-lang/modules` returns the list, which is empty
without layers or modules. This decision only exposes the hook and the registry; the auto-imports feature decides
how to read it. Explicit imports stay the default.
