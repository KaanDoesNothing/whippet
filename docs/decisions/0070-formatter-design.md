# 0070: Formatter design

**Status:** accepted, 2026-12-30

## Decision

`packages/prettier-plugin-whippet` is a Prettier 3 plugin. Its parser is Whippet's own (`parse` from
`whippet-lang/compiler`, now exported together with the node types as `ast`), and its printer builds the canonical
text from the syntax tree plus the original source.

- **Files with parse errors are refused**, with every diagnostic in the message and `loc` set so Prettier prints a
  code frame. A recovered tree may have dropped parts of the file, so printing it could lose code.
- **Anything that is content is copied from the source**, not rebuilt from the tree: literal text in templates
  (escapes such as `\{` stay as written), text block lines, stylesheets, types, and any embedded code Prettier could
  not format. Only spacing around constructs and the code inside `{}` change.
- **Comments are found in the source** instead of the tree. The parser skips `//` lines, so `ast.ts` has no record of
  them; adding one would touch the contract every stage shares. A line starting with `//` is a comment unless it lies
  inside embedded code (TypeScript's comment), a text block (text, decision 0011), a stylesheet, or an attribute list
  (whose comments the head printer handles). Each comment is printed before the line that followed it, at the level
  it was written, but no deeper than one level under the line before it and no shallower than the line it
  introduces. Comments carry no structure, so moving their indentation never changes meaning.
- **Blank lines** are kept where the author left at least one, collapsed to one, and dropped at the start of a block
  and of the file. The file ends with one line break.
- **Indentation of structural lines is not a formatting choice**: the parser already requires exactly two spaces per
  level, so a file that parses has canonical indentation. Continuation lines of code kept as written therefore keep
  their absolute indentation and stay valid.
- The printer works on strings and hands Prettier the result with literal line breaks, so whitespace inside
  multi-line template literals is never trimmed or re-indented.

## Why

The goal of milestone 2 is that formatting twice changes nothing and never changes meaning. Printing content from
the source, and keeping code as written whenever there is doubt, makes both properties easy to hold. The tests check
them on every `.whip` file in the repository and on fuzzed input: the output parses, formatting it again is a no-op,
the syntax tree is the same, and the generated module is the same after both are put through Prettier.

## Consequences

- A lone `\r` (not part of `\r\n`) is a line break to Prettier, which normalizes line endings before any plugin runs,
  but text to Whippet. `whippet fmt` refuses such a file instead of changing it.
- `div.card` is not shortened to `.card`, and `title={title}` is not shortened to `{title}`: both are style choices
  the ESLint rules can make, not the formatter.
