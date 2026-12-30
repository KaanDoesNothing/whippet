# 0250: Where compile and render time goes

**Status:** accepted, 2026-12-30. Item 8 of [after milestone 9](../plans/after-milestone-9.md).

## Method

- `bun bench/phases.ts` prints the median time of each compile phase (parse, analyze, generate) per admin
  template. CPU profiles come from a loop of one phase run under `bun --cpu-prof --cpu-prof-dir=<dir> <script>`,
  summed by function (self and total time).
- Every claimed gain is an **A/B on the same machine at the same time**: the same script run alternately with and
  without the change, several rounds, medians compared. About ten agents shared the machine while this was
  measured (CPU load around 90%), so single runs moved by up to 2x and only interleaved comparisons count.
- Machine: AMD Ryzen 7 5800 (8 cores), Windows 11, Bun 1.5.0.

## Findings

**Compile.** Parsing is the largest phase, and inside it oxc is: 70% of parse time is `parseSync`, called once
per embedded expression, statement list, type or pattern to validate it (about 13 µs per call, of which 5 µs is
turning the AST JSON back into objects). `Users.whip` makes 76 such calls. The lexer is under 1%.

Since the live compiler work, analysis and code generation of files with `@client` call oxc again for the same
code (`parseCode` in `ts.ts`, from `live/check-markup.ts`, `live/codegen.ts` and `live/names.ts`): for
`Orders.whip` 60% of analyze plus generate is oxc, so the same expression is parsed two or three times per
compile. Numbers at the time of writing (median µs, loaded machine):

| Template         | parse | analyze | generate |
| ---------------- | ----: | ------: | -------: |
| Login.whip       |    54 |       7 |       22 |
| AdminLayout.whip |   445 |      52 |       51 |
| Orders.whip      |   734 |     522 |      535 |
| Users.whip       |  1949 |    1436 |     1545 |

**Render.** For the 100-row table benchmark, `escape` was 50% of render time (the fixture escapes text with
`<`, `&` and quotes in every row), then `classAttr` (16%) and `isSafeUrl` (10%). Code generation already folds
static HTML into one string per run of markup, so the remaining cost is in the runtime helpers.

## Consequences

- Runtime and parser fast paths in [0251](0251-runtime-and-parser-fast-paths.md).
- Proposals for the compiler, which another workstream owns, in [0256](0256-compiler-performance-proposals.md).
