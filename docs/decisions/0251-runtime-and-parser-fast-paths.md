# 0251: Fast paths in escaping, attributes and code validation

**Status:** accepted, 2026-12-30. Follows the measurements of [0250](0250-performance-measurements.md).

## Decision

Output is byte-identical and security checks are unchanged; each fast path only skips work whose result is
already known.

1. **`escape`** uses `Bun.escapeHTML`, which replaces the same five characters natively. It writes `'` as
   `&#x27;`; Whippet keeps `&#39;`, so when the input had a `'` the result's `&#x27;` are rewritten. That rewrite is
   exact: every `&` in the escaped text starts an entity the escaper wrote, so `&#x27;` can only come from `'`.
   The regex version stays as `escapeReference`, and a test compares both on 20,000 generated strings (lone
   surrogates, NUL and `&#x27;` in the input included).
2. **`classAttr`** splits a part on whitespace only when it has some, and no longer builds an intermediate array.
3. **`isSafeUrl`** skips the two cleaning replaces when the URL has no tab or line break and does not start with
   a control character or space.
4. **`checkCode`** (`ts.ts`) accepts without calling oxc: an ASCII name or a `.`/`?.` property path whose first
   name is not a reserved word, a plain name as a loop variable, and `null`, `true`, `false`, decimal numbers
   without a leading zero and quoted strings without escapes or line breaks as expressions. Everything else,
   every reserved and strict-mode word included, still goes to oxc. A test checks the fast answer against oxc
   for every reserved and contextual keyword, as a name, a path root and a property.

## Gains (A/B, same machine, interleaved)

| What                                            | Before       | After        |
| ----------------------------------------------- | ------------ | ------------ |
| `escape`, plain text                            | 42 ns        | 33 ns        |
| `escape`, `User <42> & "friends" 'quoted'`      | 782 ns       | 367 ns       |
| `escape`, 560 characters with 120 to escape     | 12,275 ns    | 1,638 ns     |
| 100-row table render, only `escape` swapped     | 270–331 µs   | 178–186 µs   |
| 100-row table render, all three runtime changes | 249 µs\*     | 102 µs\*     |
| parse of five admin templates                   | about 7.2 ms | about 6.4 ms |

\* Two runs a few minutes apart rather than interleaved; the interleaved `escape` row above is the firmer number.

The parser gain is small (about 10%) because most validated code in the admin example is calls and statements,
not plain paths; the larger win is parsing each piece once ([0256](0256-compiler-performance-proposals.md)).

## Why not more

- A cache of oxc results keyed by code text would make repeated compiles of one file nearly free, which is what
  the compile benchmark does, so it would hide real costs. A cache scoped to one `compile` call is proposed in
  0256 instead.
- oxc's raw transfer option halves the per-call cost, but it is experimental and its lazy variant failed to
  allocate its buffer on this machine.
