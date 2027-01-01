# 0885: `whippet check` reports a missing component import

**Status:** accepted, 2027-01-01. Found by the tracker dogfood app ([0025](0025-dogfooding.md) item 1, findings in
[0870](0870-dogfooding-findings.md)). Concerns the checker of [0053](0053-whippet-check-program.md) and the `*.whip`
wildcard of [0051](0051-typed-props-for-typescript-importers.md). No syntax change, no new dependency.

## Problem

The tracker's issue page imported `../../components/CommentThread.whip` before that file was written.
`whippet check` said "no problems in 83 .whip files", and the page failed only when it was requested.

`whip-modules.d.ts` declares `declare module "*.whip"` (and `"*.md"`), so a TypeScript file can import a component
without generated types. TypeScript uses an ambient wildcard module whenever resolution fails, so an import of a file
that does not exist resolves to that declaration, a component with open props, and no error is reported. The
checker's host resolves existing `.whip` files to their shadows; a missing one fell through to the wildcard. The same
held for `.ts` files of the project, and for `.md` imports.

## Decision

After type checking, the checker looks at every relative import (`./` or `../`) of a `.whip` or `.md` file, in `.whip`
files (`@import` lines) and in the project's `.ts` files (import and export declarations), and reports the ones whose
file does not exist as the error TypeScript gives for any other missing module:

```text
error WHIP5001: Cannot find module '../../components/CommentThread.whip' or its corresponding type declarations. (TS2307)
```

at the `@import` line, or at the specifier in a `.ts` file. Package imports (`whippet-lang/ui/Tabs.whip`) are resolved
through the package's `exports` as before.

## Alternatives

- **Drop the wildcard.** Every TypeScript importer of a component would then need `whippet types` first.
- **Resolve a missing file to nothing in the host.** TypeScript then still applies the wildcard; tried and refused.

## What it found at once

The docs build runs the checker over the samples. Four imported templates that were not where they said
(`./views/Hello.whip`, `./views/Greeting.whip` and `../tooling/Greeting.whip` twice); they moved to the paths the
snippets show. One of them, the `render(Greeting, { nmae: "Ada" })` snippet of the check page, was meant to show an
error that `tsc` reports, and never had: the wildcard took the import. It now carries `@ts-expect-error`, so the
build fails if the error ever goes away.
