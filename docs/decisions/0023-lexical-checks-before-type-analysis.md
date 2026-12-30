# 0023: Lexical checks on embedded code in milestone 1

**Status:** accepted, 2026-12-30. Superseded for `pending()` and where code runs by [0171](0171-live-compiler.md): those checks use the oxc syntax tree and scope analysis.

Two milestone 1 jobs need to look inside embedded TypeScript: finding `pending(...)` calls (WHIP9001) and
splitting a `@component` parameter list into names, types and defaults.

The brief asks for a real syntax tree and scope analysis to decide where code runs. That analysis arrives with
live components. For milestone 1, `compiler/codegen/scan.ts` uses a small lexical scanner: it blanks strings,
template text and comments, then finds `pending` followed by `(` that is not a member call, and splits parameter
lists at top-level commas. It is never used to decide where code runs.

**Limits:** regular expression literals are not recognized, and a local function named `pending` is reported
too. Both are rare in markup expressions. When scope analysis exists (milestones 3 and 4), these checks move onto
the oxc syntax tree through `ts.ts`, and this scanner is removed.
