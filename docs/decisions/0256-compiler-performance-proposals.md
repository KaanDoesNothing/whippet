# 0256: Compiler performance proposals

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). For whoever owns `parse/`, `analyze.ts`, `codegen*` and `live/` next; measured
in [0250](0250-performance-measurements.md), not implemented with it because that code was changing at the time.

1. **Parse each piece of code with oxc once per compile.** `checkCode` (parser) and `parseCode` (live markup
   checks, live code generation, `importNames`) parse the same text again. A `Map` from kind and code to result,
   created in `compile()` and passed down, or the parsed program kept on the `Code` node, would remove most of the
   oxc time in analyze and generate for files with `@client` (50 to 60% of those phases for `Orders.whip`) and
   keep every result per compile, so benchmarks stay honest.
2. **Validate a file's expressions in one oxc call.** About 13 µs per call is fixed cost; joining a file's
   expressions into one program (each wrapped in its own statement, with offsets mapped back) would turn 76 calls
   for `Users.whip` into one or two. Errors would still be reported per piece by their offsets.
3. **Skip `await` for components without async work.** Every component's `render` is `async`, so a page with many
   child components pays one promise per child. Where the compiler can see that a child is a static component
   with no `@route` or async expression, it could call a synchronous render.
4. **`children` in `ts.ts`** (13% of analyze plus generate self time) walks every key of every AST node; a list of
   child keys per node type would avoid visiting strings and numbers.

Output and diagnostics must stay identical; the snapshot tests and `bench:check` show both.

## Done in milestone 6 (proposals 1 and 4)

**Status update, 2026-12-30:** proposals 1 and 4 are implemented; 2 and 3 are still open.

- **1.** `compile()` runs inside `withParseCache` (`compiler/ts.ts`): oxc results are kept by the exact text given
  to oxc, and `parseCode` trees by role and code, for that one call only. The cache is dropped when `compile`
  returns, so the compiler keeps no state between calls and every benchmarked compile parses from scratch. A
  tree's offsets are shifted once, when it enters the cache; no caller mutates a tree.
- **4.** `children` (which already read only oxc's `visitorKeys`, not every field) became `eachChild`, a callback
  that builds no arrays of `[key, node]` pairs. Its effect is within the noise of the measurement below.

The output of all 248 `.whip` files in the repository (code and diagnostics) is byte-identical before and after.
`bun bench/phases.ts` gained a `compile` column, since the cache helps only a whole compile (each phase measured
alone still parses for itself). Median µs on the baseline machine, with other work running:

| File               | compile before | compile after |
| ------------------ | -------------: | ------------: |
| `AdminLayout.whip` |            364 |           326 |
| `Dashboard.whip`   |            943 |           519 |
| `Orders.whip`      |          1,520 |           980 |
| `Settings.whip`    |            818 |           523 |
| `Users.whip`       |          2,580 |         2,017 |

The compile entries of `bench/baseline.json` were re-recorded after this change (13 entries, 13 to 52% faster);
the other entries were left as they were.
