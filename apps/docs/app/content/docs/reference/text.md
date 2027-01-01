---
title: Text and expressions
description: Inline text, text lines, text blocks, interpolation, escaping and @html.
imports:
  Callout: ../../../components/Callout.whip
  Compiled: ../../../components/Compiled.whip
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

::Sample(name="reference/text")

::Output(name="reference/text")

## Ways to write text

- After the element name on the same line: `h1 Hello`.
- On a text line starting with a pipe: `| Hello`. Adjacent text lines are joined by one space. A text line next to an element line gets no space: `| Write to` followed by `a(href={url}) us` renders `Write to<a …>`. Write `| Write to{" "}`, or start the text line after an element with a second space (`|  and more`), where a space belongs.
- In a text block: an element name ending with a dot, such as `p.`, followed by indented lines.

Literal HTML written in template text passes through unchanged. Values never do.

## Expressions

`{expr}` inserts the value of a TypeScript expression, escaped for where it appears. Write `\{` for a literal brace. An expression that is not valid TypeScript is [WHIP2005](/errors/whip2005).

## Escaping

::Sample(name="reference/escaping")

::Output(name="reference/escaping")

Escaping depends on the context: text, quoted attributes, URL attributes, style properties and embedded JSON each have their own rules. URL attributes such as `href` block `javascript:` and other unsafe schemes.

## Raw HTML

::Sample(name="reference/raw-html")

::Output(name="reference/raw-html")

::Callout(title="Only for HTML you trust" tone="warning")
  `@html` writes a value without escaping. Never pass it anything a user typed, except through [`renderMarkdown()`](/guides/markdown#markdown-from-visitors), which makes it safe. Explain each use in a comment above it.

## Compiled result

Each value is escaped for its context by a runtime helper: `$w.escape` in text, `$w.attr` in attributes, which also checks URLs. Text that has no values is a plain string:

::Compiled(name="reference/escaping")
