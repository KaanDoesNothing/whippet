# 0022: Details of static code generation

**Status:** accepted, 2026-12-30

Choices made while generating code for milestone 1, where the brief leaves room.

1. **Literal attribute text passes through.** `title="Tom &amp; Jerry"` is written as written, with only `"`
   turned into `&quot;`. This matches the brief's rule for text ("literal HTML written in template text passes
   through unchanged"). Values in `{...}` are always escaped.
2. **Attribute order.** Shorthand classes come first, then the shorthand id, then attributes in source order.
   The merged `class` and `style` attributes are written where their first part appears. Classes merge as
   decision 0007 says.
3. **Whitespace.** Adjacent `Text` siblings (inline text, `|` lines, text block lines) are joined by one space;
   nothing else adds whitespace. Text separated by an element or a directive is not joined.
4. **`null` and `undefined` in text** render nothing. `false` and `0` render as `false` and `0`.
5. **Component props.** A bare attribute passes `true`. Quoted text passes a plain string, not HTML: character
   references in it are not decoded, and the receiving component escapes it when it outputs it. `{expr}` passes
   the value. A prop named `__proto__` is set as an own property.
6. **Local components** (`@component`) are hoisted to module scope, so they can be called before the line that
   declares them and cannot see the outer component's props or `@let` values. Their id is the file's id plus
   `#Name`.
7. **`@for`** compiles to `for...of`, so any iterable works. The `key` is not evaluated in static rendering; it
   matters for morphing in milestone 3.
8. **`@match`** compiles to `switch`, so cases compare with `===`. Without a matching case and without
   `@default` it renders nothing; the exhaustiveness check (WHIP3002) needs types and comes with `whippet check`.
9. **Void elements** (`input`, `br`, `img`, ...) get no closing tag, and content inside one is WHIP3004.
10. **`@whippetHead`** renders nothing for static pages. (Since milestone 4 it writes the page's styles, see 0152.)
11. **Generated names** start with `$` (`$w`, `$ctx`, `$props`, `$o`, `$i1`). Templates should not declare names
    that start with `$`.
