# Milestone 1 plan

**Build:** workspace, CI, lexer, parser, static HTML output, escaping, diagnostics, Bun loader, Elysia `render`.
**Done when:** the admin's `Login.whip` renders correctly, and the escaping and fuzz tests pass.

## Scope

1. **Workspace and CI.** Bun workspaces, strict tsconfig, ESLint 10 flat config with `strictTypeChecked` +
   `stylisticTypeChecked`, Prettier, `bun run check`, GitHub Actions running that one command.
2. **Diagnostics.** `Diagnostic` with code, message, start/end line+column, suggestion; code-frame printer.
3. **Lexer and parser.** Parse the _whole_ language into the AST in `ast.ts`, including `@server`, `@client`,
   `@match` and composition, so every admin file parses without errors. Embedded TypeScript goes through
   `ts.ts` (oxc-parser) for validation and positions. The parser recovers and reports several errors.
4. **Static code generation.** A `.whip` file compiles to an ES module whose default export renders HTML
   strings: props with defaults, elements, classes/ids, attributes (with the null/false/true and
   `aria-*`/`data-*` rules), interpolation, text lines and blocks, `@html`, `@if/@else`, `@for/@empty`,
   `@match`, `@let`, `@children`, `@slot`/`@render`, `@component`, `@doctype`. Live features (`@server`,
   `@client`, `on:`, `bind:`, `show`, `pending`) compile to a clear "available in milestone N" error.
5. **Escaping.** Context-specific: text, quoted attributes, URL attributes (block `javascript:` and other
   unsafe schemes), style properties, JSON. Dynamic values in `script`, `style` and `on*` attributes are a
   compile error.
6. **Bun loader** (`whippet-lang/bun`) registered via `bunfig.toml` preload, plus the `Bun.build` plugin.
7. **Elysia plugin** (`whippet-lang/elysia`): `secret` length check, `context`, `render(Component, props,
{ status, layout, layoutProps })` returning an HTML `Response`.
8. **Example.** Copy all admin files from the brief; `Login.whip` renders through Elysia in an end-to-end test.
9. **Tests.** Unit, compiled-output snapshots, escaping security tests, parser fuzzing (never crash, never hang),
   95% line coverage on compiler and server.
10. **Benchmark baseline** for compile time and render throughput in `bench/baseline.json`.
11. **Docs.** A site written in `.whip` with Tailwind (user request, replaces VitePress), static-built, with the "experiment" notice, a start page, reference pages for the static
    syntax, and one page per error code introduced.

## Work split (parallel agents)

| Agent                | Owns                                                                             |
| -------------------- | -------------------------------------------------------------------------------- |
| Parser               | `compiler/lexer.ts`, `parser.ts`, `ts.ts`, parser tests and fuzzing              |
| Codegen and escaping | `compiler/codegen.ts`, `compiler/index.ts`, `server/`, escaping tests, snapshots |
| Integration          | `bun.ts`, `elysia.ts`, `examples/admin`, end-to-end Login test                   |
| Tooling and docs     | root config, CI, lint, bench harness, README, `apps/docs`                        |

All agents build against the shared contract in `ast.ts` and `diagnostics.ts`. Changes to it are coordinated.
