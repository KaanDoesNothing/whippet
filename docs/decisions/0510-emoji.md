# 0510: Emoji from a pinned list, typed names and accessible output

**Status:** accepted, 2026-12-30. Implements item 1 of [0015](0015-quality-of-life-helpers.md).

## Data and licence

The data is GitHub's [gemoji](https://github.com/github/gemoji) list at tag `v4.1.0` (MIT, copyright GitHub, Inc.),
trimmed to character, description and shortcodes and committed as `packages/whippet/data/gemoji/emoji.json` with its
`LICENSE`. `bun data/generate-emoji.ts` (from `packages/whippet`) turns it into `src/emoji/data.ts`, which is also
committed. **No package dependency** is added: nothing downloads at install or build time, and a unit test fails when
the committed table and the generator disagree. Both files are in `.prettierignore`.

Not chosen: `emojibase-data` as a dev dependency (larger, CLDR-licensed data and a second naming scheme) and a hand-
made list (every name would be ours to maintain).

## Names

- Every GitHub shortcode in camelCase (`joy`, `thumbsup`, `smileyCat`), then every Unicode description in camelCase
  (`faceWithTearsOfJoy`, `thumbsUp`, `flagUnitedStates`), unless an earlier emoji took the name. Accents are dropped;
  names that would start with a digit (`+1`, `100`) are skipped. 2,744 names for 1,870 emoji.
- `EmojiName` is the generated union, so `emoji.jyo` is a type error in `whippet check` and completion lists the names
  in the editor (a language server test covers it).
- Markdown accepts the GitHub shortcodes as written (`:+1:`, `:smiley_cat:`) and the camelCase names.

## Output

An `Emoji` value is a frozen object: `char`, `label`, `shortcode`, `html`, with `toString()` and `toJSON()` giving the
character. It carries its span under `Symbol.for("whippet.html")`, and `escape()` returns that markup for such a value.
Only template text passes values to `escape` unconverted (attribute helpers call `toText` first), so text writes
`<span role="img" aria-label="…">char</span>` and attributes, strings, JSON and browser-computed text get the bare
character. The check is one `typeof` for strings, so the escaping benchmark is unaffected.

**Deviation to raise:** 0015 shows `aria-label="joy"`. The label is the Unicode description ("face with tears of
joy") instead: it is what screen readers would say for the character and is a sentence, where many shortcodes are
abbreviations (`+1`, `smiley_cat`).

## Errors

- **WHIP3030** (unknown emoji): the loader, next to the icons' check (0463), looks up each `name.member` where `name`
  is the local name of `emoji` imported from `whippet-lang/emoji`, in every piece of embedded code of the template,
  and suggests the closest name. The scan is a regular expression over each `Code` node, not a parse: `x.emoji.y` and
  other objects are skipped, but a string literal containing `emoji.foo` would be checked. 3022–3024 were left free
  because the client compiler's numbers jumped to 3025 while this was built.
- **WHIP6009** (unknown shortcode, a warning): with `markdown.emoji`, the text callback marks shortcode-shaped words
  with STX/ETX control characters, which Markdown never passes through from a source. Code spans and blocks turn the
  marks back into text; headings and alt text read the character; the rest becomes the span, or the text as written
  plus the warning at its own place in the source. Words inside other words or times (`10:30:45`) are not shortcodes.
