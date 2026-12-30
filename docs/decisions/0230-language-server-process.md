# 0230: The language server is a Node program bundled with Bun

**Status:** accepted, 2026-12-30

## Decision

- `packages/vscode-whippet` is a full VS Code extension: `src/extension.ts` (the client) starts
  `src/server/main.ts` (the language server) and talks to it over **stdio** with the Language Server Protocol.
- VS Code runs extensions in its own Node, and starts a server given as a `module` with that same Node. The server
  is therefore a **Node program**, not a Bun one: users need nothing installed besides VS Code. Bun is the build
  tool: `bun build.ts` bundles the client to `dist/extension.cjs` (CommonJS, `vscode` external) and the server to
  `dist/server.mjs` (ESM, target `node`), with the Whippet compiler, TypeScript and Prettier inside (decision 0236).
- The server code is written against the protocol only (`startServer(connection)`), so tests run it in the Bun
  test process over in-memory streams, and a second test runs the bundle with `node` over real stdio
  (decision 0237).
- `engines.vscode` is `^1.100.0`, which `vscode-languageclient` 12 supports. `@types/vscode` is pinned to that
  version so the code cannot use newer API by accident.

## New dependencies

All are `devDependencies` of the private extension: they are bundled into `dist/`, never installed by users.

- `vscode-languageserver` 11.0.2 and `vscode-languageserver-textdocument` 1.0.16: Microsoft's server library and
  incremental text documents. The protocol plumbing (JSON-RPC, document sync, capability negotiation) is large and
  subtle; this is the reference implementation other VS Code language servers use.
- `vscode-languageclient` 12.0.0: the matching client, which starts the server and maps protocol results to VS Code.
- `@types/vscode` 1.100.0: types for the client.
- `typescript`, `prettier`, `prettier-plugin-whippet`, `whippet-lang` and `oxc-parser` are already in the
  repository. The extension lists them so the build resolves them from its own folder.

## Alternatives

- **The server under Bun.** Would need Bun on every user's machine and a `command` instead of a `module`, and VS
  Code's Node inspector could not debug it.
- **TypeScript's server (tsserver) with a plugin.** Fits `.ts` files, but `.whip` files are not TypeScript:
  diagnostics, completion of elements and directives, and formatting would still need a server of their own.
