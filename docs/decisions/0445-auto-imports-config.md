# 0445: `autoImports`, off by default

**Status:** accepted, 2026-12-30. Item 4 of [0013](0013-nuxt-parity-scope.md), which keeps explicit imports the
default so the compiler stays pure and errors stay precise. Coordinates with [0436](0436-components-registry.md).

```ts
autoImports: {
  components: ["app/components", { dir: "app/ui", prefix: "Ui" }],
  helpers: [{ from: "./app/format", names: ["money"] }],
}
```

- `components`: folders relative to the root, searched recursively; only `.whip` files with PascalCase names count,
  named after the file (with the folder's `prefix`). `{ dir, prefix }` is the shape of a module's
  `addComponentsDir` (0436).
- `helpers`: named exports of a module (a path relative to the root, or a package). Listing names keeps the table
  exact without importing the module to discover its exports.
- One name from two places stops the build: `whippet: autoImports: Card comes from both A and B. Rename one, or
import it explicitly with @import.` Config problems use the same one-line format.
- Layers' and modules' folders (`componentsDirs(root)` of 0436) join the table only once the config has
  `autoImports`, even `{}`: a project never gets implicit names it did not ask for.
- `registerAutoImports(folder | helpers)` in `src/auto-imports/` adds to the same registry from code in the process
  (a module's setup); the table is rebuilt after each registration.
- `AutoImportsOptions` is part of `WhippetOptions`, so `defineConfig` types it.
