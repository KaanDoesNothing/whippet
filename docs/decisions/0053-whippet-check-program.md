# 0053: How `whippet check` runs TypeScript

**Status:** accepted, 2026-12-30

**Project:** the `tsconfig.json` nearest to the first path argument (or to the working directory), or the one given
with `--project`. Its compiler options are used with `noEmit`. `.whip` files are found through the config's
`include` and `exclude` by passing `.whip` to TypeScript's config parser as an extra file extension. Path arguments
add the `.whip` files under them and limit reporting to files under them. Without a config, strict defaults are used
and the working directory is searched. Files under `.whippet/` are skipped.

**Program:** one `ts.createProgram` per run with a wrapped compiler host. Each `.whip` file is the in-memory module
`<file>.whip.ts`, created on first use from the file on disk. Relative `.whip` imports resolve to those modules before
normal resolution, so `.whip` and `.ts` importers always see the current props, never a stale `.d.whip.ts`. When a
shadow's own `whippet-lang` or `elysia` import cannot be resolved from the project, it resolves from the
`whippet-lang` package. TypeScript's `lib.*.d.ts` files are parsed once per process.

**Reports:** compiler diagnostics (parser and analysis) for each `.whip` file, then mapped TypeScript diagnostics. A
file with parse errors gets no type diagnostics, because they would only repeat the parse error. TypeScript
diagnostics in the project's `.ts` files are reported too (as WHIP5001 with the `TSnnnn` code in the message),
because that is where `render(Login, { eror: null })` lives. "Declared but never used" errors in generated scaffold
are dropped; any other scaffold error is reported at the nearest mapped position, so it is never lost.

**CLI:** `whippet check [paths]` exits with 1 on errors and 2 on usage problems (unknown option, missing config,
TypeScript not installed). `typescript` is an optional peer dependency (`^6.0.3`), loaded only by `check` and
`types`. `whippet fmt` is loaded on demand from `src/fmt.ts`, which the formatter owns.

**Alternative:** a `LanguageService` allows incremental runs and is what the editor extension will need (milestone 8).
A one-shot program is simpler and enough for a command. The host is separate from the run, so switching later stays
local to `check/index.ts`.
