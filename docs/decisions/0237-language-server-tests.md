# 0237: Testing the language server

**Status:** accepted, 2026-12-30

## Decision

- `test/server.test.ts` starts the server in the test process and a protocol client on the other end of two
  in-memory streams (`test/lsp.ts`). Every request goes through JSON-RPC exactly as from VS Code: `initialize`,
  `didOpen` and `didChange`, `publishDiagnostics`, hover, definition, completion, `completionItem/resolve` and
  formatting. No VS Code is needed.
- The fixtures are a small project in `test/fixtures/app` with its own `tsconfig.json`, so the repository's config
  does not leak in. Files on disk are valid, because ESLint parses every `.whip` file in the repository. Broken and
  half-typed files are opened with in-memory text at paths that do not exist, which the server treats like unsaved
  files.
- `test/bundle.test.ts` builds `dist/` and runs `node dist/server.mjs` over stdio: the bundle, TypeScript's library
  files and the native oxc-parser binding all have to work under Node, which is what VS Code runs. It is skipped
  when `node` is not on the path.
- `packages/whippet/test/check/lsp-map.test.ts` covers the reverse mapping rules of decision 0231.
- The client (`extension.ts`) only builds options for `vscode-languageclient`. It is type-checked and bundled but
  not run in tests, which would need a VS Code instance.
