# Whippet

Indentation-based template language with live, server-driven components, shipped as an Elysia plugin, Bun first.
npm name `whippet-lang`, extension `.whip`. **This is an experiment** built out of curiosity to see what AI can do;
README and docs must say so plainly. Never publish packages or deploy without asking.

The full design brief lives at https://claude.ai/artifact/BGLZdHxTZwqGPAQ8pmunWk, copied to `docs/brief.md`. It is the source of truth for
syntax and behavior. Never quietly change the syntax to make a test pass: if the design is ambiguous or wrong,
write a record in `docs/decisions/` and raise it.

## Commands

```bash
bun install
bun run check        # everything CI runs: format, lint, types, tests, build, examples, docs. Must be warning-free.
bun run test         # bun test across workspaces
bun run test:cov     # with coverage (floor: 95% lines in compiler/ and server/)
bun run typecheck    # tsc --noEmit -p .
bun run lint         # eslint . --max-warnings 0
bun run format       # prettier --write .
bun run bench        # compile time, render throughput; compares to bench/baseline.json
bun run docs:dev     # build the docs site (written in .whip + Tailwind) and serve it
bun run docs:a11y    # axe, 360 px overflow and keyboard checks on every built docs page (needs Playwright Chromium)
```

## Layout

```text
packages/whippet/            published as whippet-lang
  src/compiler/              pure: source text in, code + diagnostics out. No fs, no globals.
    ast.ts                   AST node types (the shared contract)
    diagnostics.ts           Diagnostic type, codes (WHIPxxxx), code frames
    lexer.ts / parser.ts     line-oriented lexer, recovering parser
    ts.ts                    the ONLY module that imports oxc-parser
    codegen.ts               AST -> ES module source
    index.ts                 compile(source, options) -> { code, diagnostics }
  src/server/                escaping and render helpers used by compiled code
  src/elysia.ts              Elysia plugin  -> whippet-lang/elysia
  src/bun.ts                 Bun loader + Bun.build plugin -> whippet-lang/bun
apps/docs/                   docs site, written in Whippet itself with Tailwind CSS
examples/admin/              acceptance example from the brief
docs/decisions/              one Markdown record per design decision (NNNN-title.md)
docs/plans/                  milestone plans
bench/                       benchmarks and baseline
```

## Rules

- TypeScript is pinned to 6.0.x because `typescript-eslint` 8.79 needs `<6.1.0`. Do not bump to 7.
- Strict TS with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. No `any`, no `@ts-ignore`,
  no `as` assertion without a comment giving the reason.
- Small single-purpose modules, plain functions and data. No abstraction without a second real use.
- Comments explain why. Every public export has TSDoc with an example.
- Every compiler error has a stable `WHIPnnnn` code, exact line and column, a code frame, a suggestion where
  possible, and a page under `apps/docs/errors/`. The parser recovers and reports several errors per run.
- Alpine (later milestones) is an implementation detail: never visible in templates, errors or public APIs.
- Each new dependency gets a decision record.
- Check current Bun, Elysia, Alpine and ESLint docs rather than memory.
- Work one milestone at a time; stop for review when its acceptance checks pass.
