# 0007: Inline markup, class merging, escapes and other details found by dogfooding

**Status:** accepted, 2026-12-30. Found while writing the docs site in Whippet (decision 0040). The user
left design choices to Claude.

## 1. Inline markup inside text

`| Use` followed by a `code` line renders `Use<code>…` with no space, because sibling lines produce no whitespace.
That rule is right for block layout, and changing it would make whitespace depend on whether an element is
inline, which is fragile.

**Decision:** inline markup in running text is written as literal HTML, which the brief already allows
("Literal HTML written in template text passes through unchanged; values never do"):

```pug
p Use <code>@if</code> to show content conditionally, and {name} stays escaped.
```

The reference documents this as _the_ way to write mixed inline content. Text blocks (`p.`) work the same way.

## 2. `.class` shorthand and `class="..."` together

Tailwind classes such as `dark:bg-zinc-900` or `bg-white/90` cannot be written as shorthand, and they should not
be: the shorthand stays limited to `[A-Za-z0-9_-]` names, so it never needs escaping rules.

**Decision:** shorthand, a `class` attribute and conditional classes may be combined on one element. They are
merged in this order: shorthand classes, then the `class` value, then `.name={cond}` toggles that are true.
Duplicates are removed (first occurrence wins), and the result is a single `class` attribute. Writing `class`
twice is still WHIP3001.

## 3. Backslashes and braces in text

**Decision:** in text and quoted attribute values, `\{` is a literal `{` and `\\` is a literal `\`. Any other
backslash is literal as written. A lone `}` needs no escape.

## 4. Empty control-flow branches

**Decision:** `@if`, `@else if`, `@else`, `@for`, `@empty`, `@case` and `@default` with no indented content are
an error, WHIP2010 "Expected content", with the suggestion to add content or remove the branch. An empty branch
is almost always a forgotten indent. Comments do not count as content. To render nothing for some values, use
`@if` around the `@match`, or `@default` for the cases that render something. Actions keep their own rule:
`action refresh()` may be empty.

## 5. Quotes inside `{...}` in a quoted attribute

**Decision:** inside `{` … `}` the TypeScript lexer applies, so strings, template literals and nested braces
inside the expression do not end the attribute value. `class="badge-{tone ?? "neutral"}"` is valid. The scanner
finds the closing `}` with the same bracket matching it uses for multi-line expressions.

## 6. `@component` parameters

**Decision:** the parameter list uses the same form as `@props` lines, separated by commas:
`@component Badge(label: string, tone: "good" | "bad" = "good")`. A default applies when the attribute is
missing or `undefined`. A parameter without a default whose type does not include `undefined` is required;
`whippet check` reports a missing one (milestone 2).

## 7. Calling a component without props

**Decision:** `Banner` and `Banner()` are equivalent. The formatter (milestone 2) writes `Banner`.
