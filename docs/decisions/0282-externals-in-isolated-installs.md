# 0282: Packages left out of the bundle, in workspaces with isolated installs

**Status:** accepted, 2026-12-30. Amends [0122](0122-build-output-and-start.md). Found by the docs migration
([0281](0281-docs-site-as-a-whippet-project.md)).

## The problem

`whippet build` leaves `oxc-parser`, `typescript`, `prettier` and `prettier-plugin-whippet` out of `dist/server.js`
as bare imports, which resolve at runtime from `dist/`. In a Bun workspace (isolated installs by default) only
`whippet-lang` depends on `oxc-parser`. The docs' built server therefore could not load it when `content()` compiled
Markdown: "Cannot find package 'oxc-parser'".

## Decision

A `Bun.build` plugin (`src/cli/externals.ts`) marks those packages external. An import stays bare when the project
resolves the package itself, as before. When it does not, the import is written as the absolute path that the
importing file (inside `whippet-lang`) resolves it to. That path only works on the machine that built the project,
which is no worse than an import that cannot resolve at all. A deployment that copies `dist/` elsewhere installs the
package next to it, as before.

Rejected: telling projects to add `oxc-parser` as their own dependency, which leaks an implementation detail into
every content site; and bundling it, because it ships native and WASM bindings.

## Tests

`test/cli/externals.test.ts`.
