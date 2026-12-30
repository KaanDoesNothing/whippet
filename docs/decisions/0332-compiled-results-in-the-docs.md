# 0332: Reference pages show the compiler's real output

**Status:** accepted, 2026-12-30

The brief asks for every language construct with "its syntax, behavior, compiled result, edge cases and errors".
No page showed a compiled result.

## Decision

- `lib/samples.ts` keeps what `compile()` returned for each sample: the server module and, when there is one, the
  browser module. `samples.compiled(name)` and `samples.client(name)` highlight them as TypeScript, and
  `samples.tree(name)` shows the parser's syntax tree as an outline.
- Pages use `::Compiled(name="reference/if")`, `::Compiled(name=... part="client")` and `::Tree(name=...)`. A sample
  with errors has no code, and asking for it fails the build.
- The outline is `apps/playground/app/outline.ts`, shared with the playground (its second use): it walks the plain
  data of `ast.ts` generically, so a new node kind needs no change there.
- Samples are rendered for `::Output` unless they are pages, live components, or files of a project (`errors/`,
  `framework/`, `tutorial/`, `lint/`): those need a request or are shown as files. Before, only `errors/` and
  `framework/` were skipped, so a live sample could not exist outside them.

## Pages

New reference pages: `@route`, `@server` (guard, state, load, action, `fail`, `dispatch`, `redirect`), `@client`
(state, `store`, `show`, `dialog(modal)`, islands), `on:`/`bind:`/`pending`, `@style`, `@markdown`. Each has the
syntax, the behavior, the compiled result, edge cases and an error table. The five existing pages gained a compiled
result and lost their "not available in milestone 1" notes.

## Consequences

Generated code in the docs changes whenever code generation changes. That is the point: the page shows what the
compiler does today. It also means a codegen change shows up in the docs diff, which reviewers should expect.
