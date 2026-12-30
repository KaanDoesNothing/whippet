# 0236: What the extension ships

**Status:** accepted, 2026-12-30. The repository's scripts never package or publish the extension.

## Decision

- `bun build.ts` (also the `vscode:prepublish` script) writes `dist/`:
  - `extension.cjs`, the client;
  - `server.mjs`, the server, with TypeScript, Prettier and the compiler bundled;
  - TypeScript's `lib.*.d.ts` files, because a bundled TypeScript looks for them next to the running script;
  - `node_modules/` with `oxc-parser` and its native binding. The compiler parses embedded code with oxc-parser,
    whose `.node` binding cannot be bundled. Bun keeps a package and its dependencies together in one folder of its
    store, and that folder is copied whole, so the binding installed for the building machine is the one shipped.
- The manifest has `main`, `activationEvents: ["onLanguage:whippet"]`, the settings (`whippet.docsUrl`,
  `whippet.typeCheckDelay`, `whippet.trace.server`) and a `repository`. `.vscodeignore` leaves out sources, tests,
  source maps and the package's own `node_modules`.
- Because everything is bundled, `vsce` must run with `--no-dependencies`. `vsce ls --no-dependencies` lists exactly
  the manifest, the readme, the grammar, the language configuration and `dist/`. Without the flag `vsce` follows
  Bun's workspace links into the rest of the repository.
- `oxc-parser` is a dev dependency of the extension (the same range as `whippet-lang`), only so the build finds it.

## Limits

A `.vsix` built this way runs on the platform it was built on, because of the native binding. A cross-platform
release would be built once per target with `vsce package --target`, each with that platform's binding.
