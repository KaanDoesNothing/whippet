---
title: "@markdown blocks"
description: "Markdown inside a template: syntax, interpolation, escaping, the compiled result and errors."
imports:
  Compiled: ../../../components/Compiled.whip
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

::Sample(name="markdown/Welcome")

`@markdown` writes Markdown inside a template. Every line indented below it belongs to the block.

## Behaviour

The block is read like a `p.` text block: `{expression}` interpolates, `\{` writes a brace, and `//` is text. The Markdown is rendered once, when the template compiles. Values are filled in when the page renders, escaped, and never read as Markdown or HTML:

::Output(name="markdown/Welcome")

## Compiled result

The HTML is already in the module as strings. Only the values are added at render time:

::Compiled(name="markdown/Welcome")

## Edge cases

- Values may appear in text, image alt text and link titles.
- Raw HTML inside the block is shown as text. The template around it can write any element.
- Heading ids come from the heading's fixed text, so `## Welcome, {name}` is `welcome` for every visitor.

## Errors

| Code | When |
| --- | --- |
| [WHIP6006](/errors/whip6006) | The configured code highlighter failed on a fence |
| [WHIP6007](/errors/whip6007) | A fixed link or image URL is unsafe, such as `javascript:` |
| [WHIP6008](/errors/whip6008) | A value in a link or image URL, or in a fence's language |

See [Markdown and content](/guides/markdown) for `.md` pages and collections.
