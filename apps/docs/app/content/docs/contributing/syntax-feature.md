---
title: Adding a syntax feature
description: "The steps for a new piece of syntax: the decision record, the tree, the parser, analysis, code generation, errors, tools and docs."
imports:
  Callout: ../../../components/Callout.whip
---

A new piece of syntax touches every layer, in this order. Each step has tests before the next one starts.

## 1. Write the decision first

The brief at `docs/brief.md` is the source of truth for syntax. A feature it does not describe, or one that changes it, starts as a [decision record](/contributing/decisions): what the syntax is, why, what it compiles to, and what was rejected. Never change the syntax quietly to make a test pass.

## 2. The tree

Add the node to `compiler/ast.ts`. Keep it plain data: a `kind`, a `span`, embedded code as `Code` with its own span. The tree is shared by the parser, code generation, the formatter, the ESLint parser and the language server, so a field added here is a field all of them will read.

## 3. The parser

Parse it in `compiler/parse/`. Recover from mistakes: report a diagnostic and keep going, so one run shows every problem. Test it in `test/parser`, including broken input. The parser fuzz test must keep passing: the parser may never crash or hang.

## 4. Errors

Every new mistake gets a stable code in `compiler/diagnostics.ts`, never reused, with:

- the exact span of the problem, and a suggestion where there is one;
- a page: an entry in `apps/docs/lib/errors.ts`, with `src/samples/errors/WHIPnnnn.whip` that must report the code and `WHIPnnnn.fixed.whip` that must not. The docs build checks both against the real compiler, and fails when a code has no page.

## 5. Analysis and code generation

If the feature uses names, teach `compiler/analyze.ts` about their scope and where they run. Then generate code in `compiler/codegen/` (or `live/` and `client/`). Add a snapshot test of the compiled output and render tests in `test/codegen`. Escaping is never optional: every value goes through the runtime helper for its context.

## 6. Types

Update `compiler/shadow.ts` so `whippet check` type-checks the new syntax, with positions that point back into the template. Test it in `test/check`.

## 7. The tools

- **Formatter:** print the node in `packages/prettier-plugin-whippet`. `whippet fmt --check` runs on the docs site, so a feature the formatter does not know fails CI.
- **ESLint:** the parser in `packages/eslint-plugin-whippet` exposes the tree. Add a rule if the feature has a common mistake; each rule needs a page example under `apps/docs/src/samples/lint`.
- **Editor:** the TextMate grammar in `packages/vscode-whippet` highlights it, here and in VS Code.

## 8. Docs

A feature is finished when its reference page is. Add a sample under `apps/docs/src/samples`, show it with `::Sample`, its HTML with `::Output` and its generated code with `::Compiled`. All three are produced by the real compiler when the site builds.

::Callout(title="Run everything" tone="note")
  `bun run check` runs formatting, lint, types, tests with coverage, the build, the benchmarks, the docs build, the accessibility check and the browser tests. It must pass with no warnings.
