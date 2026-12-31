# 0810: Performance pass: request scans, attribute helpers, class toggles and one-line code

**Status:** accepted, 2026-12-31. Item 4 of [loop wave four](0022-loop-wave-four.md); follows
[0250](0250-performance-measurements.md), [0251](0251-runtime-and-parser-fast-paths.md) and
[0256](0256-compiler-performance-proposals.md).

## Method

- Profiles: `bun --cpu-prof --cpu-prof-interval=200` on loops of one workload each (compiling every admin template,
  parsing the generated 2,000-line template, rendering `bench/fixtures/Table.whip`, `GET /blog` and `GET /stream`
  through the whole plugin), summed by function, self and total time. Suspects were then timed alone in
  micro-benchmarks before any change.
- Numbers below are **A/B, back to back, same machine**: `bun bench/run.ts` run alternately on `origin/main` and on
  this branch, five times each, medians of the five. Compile times come from a separate script that compiles every
  fixture 300 times per process after a warm-up, six processes per side, alternated. Other agents were using the
  machine (AMD Ryzen 7 5800, Windows 11, Bun 1.5.0), so single runs moved by 10 to 20%; only medians of interleaved
  runs count.
- No timing baseline was changed. Sizes are reported against `origin/main`, not re-recorded.

## Hot spots found

**`GET /blog` (about 175 µs a request on main).** Rendering is about 45% (the escape helpers alone about 20%, the
attribute helpers about 15%). Outside rendering:

1. `usesHelpers` (does the page need the app helpers script?) was 9 to 10% of the request: six `includes` over the
   20 KB page, about 18 µs. Patterns whose first characters are common in HTML (`&quot;undo`, ` data-offline`) scan
   slowly.
2. Turning the rendered page into one flat string costs about 13 to 22 µs, charged to `renderPageOutput`. This is the
   price of building a 20 KB string from thousands of pieces: building with an array and `join` costs the same in
   total (measured), so it is not a target.
3. `sourceFile`, which names the page in telemetry span attributes, ran `path.relative` three times a request even
   with telemetry off (about 2%).
4. `classAttr` took about 200 ns per call for `li.post(.featured={…})`: a `Set`, a regex test and an array spread to
   write `class="post"` or `class="post featured"`.
5. `attr` checked the name with a Unicode regex and lower-cased it two or three times per attribute written.
6. `isSafeUrl` ran two regexes on every dynamic URL, 130 ns for `https://…`.

**Compile.** oxc is still most of it (about 45% with its JSON and module-record conversion). Of the parser's own
time, `buildCode` and the code scanner were the largest: every piece of code, also one on a single line, was split
into lines and scanned for line breaks inside strings, although only lines after the first use that answer.

**`GET /stream` first bytes** (about 60 µs) has no single hot spot: Response, stream and encoder set-up, and the
`Link` header, each a few percent.

## Changes

All HTML output is byte-identical; the snapshot tests pass unchanged except the one noted under 4.

1. **`usesHelpers` is one regex** (`client/helpers/asset.ts`): the same six markers as an alternation. 18 µs to
   about 4 µs on the 20 KB page.
2. **`sourceFile` remembers its answers** per file (`telemetry/instrument.ts`), starting over when the working
   directory changes. The files are the app's own pages, layouts, loads and middleware, a bounded set.
3. **`attr` keeps what it knows about each name** (`server/attributes.ts`): whether the name is valid, its lower
   case, and whether it is `aria-*`/`data-*`, an event handler or a URL attribute, in a map of at most 1,024 names.
   Only names that passed the check are kept, so an invalid name throws every time, and names past the limit are
   checked as before. Spreads still check each name, uncached, since their names come from data. `attr("data-id", n)`
   went from about 90 to 60 ns.
4. **Class toggles without a runtime call** (`compiler/codegen/attributes.ts`): when an element has literal classes
   and toggles, and the toggles' names differ from each other and from the literal classes, the compiler writes
   ` class="post` + `(cond ? " featured" : "")` + `"` instead of `$w.classAttr("post", [cond ? "featured" : null])`.
   A single toggle without literal classes becomes `(cond ? ' class="on"' : "")`. These give exactly what
   `classAttr` gives: nothing to deduplicate, the literal classes always written, toggle names already restricted to
   `-?[A-Za-z_][\w-]*` by the parser so nothing to escape. Anything else (a `class={…}` value, repeated names, two or
   more toggles alone) still calls `classAttr`. The generated code changes, so one snapshot (`AdminLayout`'s nav in
   the live compiler tests) was updated; its HTML is the same, and a new test renders every case both ways.
5. **`isSafeUrl` answers two common cases without regexes** (`server/url.ts`): a URL whose first character is
   printable and not an ASCII letter cannot have a scheme after cleaning (cleaning only removes tabs, line breaks and
   leading characters up to space, and a scheme must start with an ASCII letter, also under the regex's `i` flag), so
   it is relative; a URL that starts with `https:` or `http:` as written is safe as it stands. A test checks the
   function against the full check on 20,000 generated URLs, including `ſ` and the Kelvin sign. 130 ns to 8 ns for
   `https://…`, 28 to 11 ns for `/blog/1`.
6. **`escape` returns a number's text at once** (`server/escape.ts`): digits, signs, `.`, `e`, `NaN` and `Infinity`
   never need escaping. Saves the native escaper call for ids and counts.
7. **One-line code skips the line work** (`compiler/parse/code.ts`): `buildCode` gives the same `Code` node without
   splitting into lines or scanning for line breaks when the range holds no line break.

## Results (A/B medians, five runs each)

| `bench/run.ts` entry                                   |             main |           branch |    change in time |
| ------------------------------------------------------ | ---------------: | ---------------: | ----------------: |
| http GET /blog (identity)                              |      5,982 ops/s |      7,228 ops/s |            -17.2% |
| http GET /blog (br)                                    |      4,720 ops/s |      5,376 ops/s |            -12.2% |
| http GET /blog (telemetry off)                         |      6,064 ops/s |      7,471 ops/s |            -18.8% |
| http GET /blog (traced, exported)                      |      5,761 ops/s |      7,021 ops/s |            -17.9% |
| http GET /blog (traced, not sampled)                   |      6,007 ops/s |      7,216 ops/s |            -16.8% |
| http GET /stream first bytes (50 ms load deferred, br) |         0.108 ms |         0.104 ms |             -3.7% |
| render bench/fixtures/Table.whip                       |     16,190 ops/s |     17,900 ops/s |             -9.6% |
| render examples/admin/views/Login.whip                 |  12,530,000 op/s |  12,260,000 op/s |     +2.2% (noise) |
| parse generated 2,000-line template                    |         13.79 ms |         11.81 ms |            -14.4% |
| escape plain / special text x1000                      | 0.013 / 0.173 ms | 0.013 / 0.175 ms |         unchanged |
| compile entries (14 files)                             |                  |                  | -6% to +7%, noise |

An earlier A/B round of the same changes, with the faster `&#x27;` replacement still in, gave the same picture
(`GET /blog` -14 to -25%, Table render -14%, large parse -12%). The compile entries of `bench/run.ts` move by
±5% between runs on this machine, so compile time was measured separately:

| File (median µs per compile, six processes per side) | main | branch | change |
| ---------------------------------------------------- | ---: | -----: | -----: |
| `AdminLayout.whip`                                   |  492 |    475 |  -3.4% |
| `Dashboard.whip`                                     |  477 |    453 |  -4.9% |
| `Login.whip`                                         |  126 |    124 |  -1.9% |
| `Orders.whip`                                        |  930 |    892 |  -4.2% |
| `Settings.whip`                                      |  510 |    492 |  -3.4% |
| `Users.whip`                                         | 2045 |   1964 |  -4.0% |
| `components/ColumnChart.whip`                        |  340 |    323 |  -5.1% |
| `bench/fixtures/Table.whip`                          |  190 |    184 |  -3.2% |
| `bench/fixtures/site/pages/blog/index.whip`          |  176 |    169 |  -3.9% |
| All 14 fixture files together                        | 5846 |   5612 |  -4.0% |

Every file was faster in this measurement; the gain is the one-line path of `buildCode`, since oxc's share did not
change.

Sizes against `origin/main`: the browser runtime is 62 bytes larger gzipped (10,687 to 10,749, +0.6%, the URL fast
path and the number case in `escape`, which the runtime shares) and the client block helpers 131 bytes (3,108 to
3,239, +4%, the attribute name map). Both are well inside the 10% budget, and the main baseline was not changed.

## What did not help, or was left out

- **A faster replacement of `&#x27;` in `escape`.** A loop of `indexOf` is 40% faster than `replaceAll` alone, but
  inside a page render the saving almost disappears (29.5 to 28.6 µs per 60-post page) because the cost moves to
  flattening the page. Not worth 60 bytes in the browser runtime; reverted. Splitting on `'` first and escaping the
  pieces, a plain JavaScript loop, and `split`/`join` were all slower in context.
- **Building `$o` with an array and `join`.** Flattening is cheaper, building is slower by the same amount.
- **A `Set`-free `classAttr`.** An array with `includes` saved about 10%; inlining the common case (change 4) removes
  the call instead.
- **Hoisting `$w.text` statics to module constants** saved about 5 ns of a 95 ns call; not worth changing every
  generated module.
- **The other per-request scans** (`data-w-client`, `data-shortcut`, about 3 µs each) already run at memory speed.
- **Repeated `new URL(request.url)` in the asset hooks** is about 1% of a request; a shared parse would touch every
  `serve` signature.
- **Compile: proposal 2 of 0256** (one oxc call per file) remains the large lever; oxc's per-call cost, including
  converting its module record, which Whippet never reads, is still the biggest single item. A wider `checkCode`
  fast path (comparisons, `!`, simple calls) would skip oxc for about a third of the remaining checks in static
  templates, but live templates need the tree anyway, so the gain on the admin example is small.
- **The code scanner** (`parse/scan.ts`, 6 to 10% of parse time) could read character codes instead of one-character
  strings; left alone, because its fuzz-tested behaviour matters more than a few percent.
