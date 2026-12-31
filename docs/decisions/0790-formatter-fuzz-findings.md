# 0790: Formatter fuzz findings: settled comments, and a fairer meaning check

**Status:** accepted, 2026-12-31. Refines [0072](0072-formatting-embedded-typescript.md) and
[0590](0590-formatter-multi-line-handlers.md).

## Problem

The seeded fuzz test of `prettier-plugin-whippet` ("1500 mutations: valid output, same meaning, idempotent", seed
`0x5eed`) failed on the `streamed-navigation` branch. That branch added `.whip` files, which shifted the corpus, so
the same seed drew other mutations. Running seeds 1 to 20 against both corpora found four more failures. Each was
minimized and checked by hand.

1. **The meaning check was too strict (the original failure).** A mutation broke the `@let key = …` line of the UI
   kit's `AvatarImage` inside a template literal's `${…}`, after `| `. The formatter joins an expression onto its
   line, as it always does, so the compiled module had no line break where the written one did. Both modules are
   the same code. The test compares them after running them through Prettier, and Prettier keeps an interpolation
   on one line unless it was written over several lines. So it printed the two modules differently. Minimized:

   ```whip
   @let key = `avatar-${hash(sourceTextThatIsLong, anotherArgumentThatIsLong, yetAnotherOne,
   7)}`
   p {key}
   ```

2. **The tree comparison read `//` inside strings as a comment.** It strips comments from embedded code before
   comparing. On `url: "https://example.com/helpers" })` it stripped the `})` with them, and the formatter, which
   puts the `})` on its own line, seemed to add a brace. The input was `button#share` from the examples, broken at
   40 columns. The same thing happened with `"[data-slo//t=…]"` and with `//` inside a template literal.

3. **Formatting twice changed a handler with a comment (a real formatter bug).** The UI kit's `Tabs` handler,
   mutated to `next = (// note\ncurrent + 1) % count;`, formatted to `next =\n// note\n(current + 1) %\ncount;`.
   Formatted again, the last two lines became `(current + 1) % count;`. Prettier does this on its own: around
   comments it does not always settle on its first pass. Action bodies go through the same step.

4. **A lone `\r`.** When a mutation leaves a carriage return without its line feed, Whippet does not read a line
   break, but Prettier rewrites the `\r` as one before the plugin sees the text. The file then had errors and the
   plugin refused it. `whippet fmt` already refuses such files with its own message (its test "refuses a lone
   carriage return").

5. **A trailing comma in the whitespace-only comparison.** A prop named `var` makes the compiled module invalid
   TypeScript. The helper then compares the modules with whitespace removed. At 40 columns the formatter broke
   `@import type { ButtonSize, ButtonVariant }` over lines and added a trailing comma, which is the same code.
   Seed 29 on `main` found it, from the UI kit's `SheetTrigger`.

None of the findings is a parser bug. The fourth fails safe: the file is refused and nothing is written.

## Decision

- **Embedded code with comments must settle.** For an `on:` handler or an action body that holds a comment, the
  plugin formats Prettier's output a second time. If that changes it, the code stays as written. Code that stays
  as written is always safe ([0072](0072-formatting-embedded-typescript.md)), and the file formats the same way the
  next time. An action body is checked at its real indentation. A handler block is checked at the full print width,
  because its depth is known only when it is printed ([0590](0590-formatter-multi-line-handlers.md)). This check
  runs only for code that holds `//` or `/*`.
- **The meaning check compares code, not Prettier's layout of it.** When the two compiled modules differ at 80
  columns, the test helper compares them again at an unlimited width. At that width Prettier breaks lines only
  where the code forces it. They must still match. Any whitespace inside strings and template text is kept, so
  this cannot hide a change to the output. On a real difference the diff is still shown at 80 columns, where it is
  readable.
- **The whitespace-only comparison also ignores a trailing comma**, one that follows something other than a comma
  and comes before `}`, `]` or `)`. A comma after a comma is kept, because `[a,,]` has a hole.
- **Comments are stripped after strings are matched.** The canonical form of embedded code skips over string and
  template literals first, so a `//` inside one is not a comment.
- **The fuzzer skips inputs with a lone `\r`.** It already skips inputs that do not parse. It treats these the same
  way, because `whippet fmt` refuses them before Prettier runs.
- Each minimized input is a deterministic regression test ("fuzz findings" in `test/fuzz.test.ts`), formatted at
  widths 120 and 40. Each must format to text that parses, means the same, and does not change when formatted
  again. The test does not depend on the corpus.

## Consequences

- A handler or action body with a comment that Prettier needs two passes to format is left as the author wrote it.
  A test can check this with the same regression inputs.
- Seed `0x5eed` and seeds 1 to 30 pass on `main` and with the `streamed-navigation` corpus.
