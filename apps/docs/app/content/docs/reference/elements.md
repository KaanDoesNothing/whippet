---
title: Elements and attributes
description: Elements, classes, ids, attributes, conditional classes, style properties and spreads.
imports:
  Compiled: ../../../components/Compiled.whip
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

::Sample(name="reference/elements")

::Output(name="reference/elements")

## Elements

A line starts with a tag name, optionally followed by text: `h2 Hello`. Lines indented below it are its children. Line breaks between sibling elements produce no whitespace.

`.card` adds a class and `#main` an id. Without a tag name the element is a `div`. A name starting with a capital letter is a component, as described in [composition](/reference/composition).

## Tags chosen when rendering

::Sample(name="reference/Action")

::Sample(name="reference/dynamic-tag")

::Output(name="reference/dynamic-tag")

An expression in braces in place of the tag name, `{tag}(...)`, chooses the element when the server renders, so one component can be a button, a link or anything else, as shadcn/ui's `asChild` allows ([decision 0673](/contributing/decisions)).

- The value must be an element name: [whippet check](/tooling/check) types it as one of the DOM's tags.
- Elements whose content is not text (`script`, `style`, `iframe`, `textarea`, `title` and the like) and names that are not elements throw when the page renders.
- A void tag such as `hr` or `img` gets no content and no closing tag.
- The tag is chosen by the server; client state cannot change it ([WHIP3015](/errors/whip3015)).

## Attributes

Attributes go in parentheses, separated by spaces, with no commas. The opening parenthesis must touch the name: `p(note)` has an attribute, while `p (note)` is a paragraph with the text (note).

A value is a quoted string, which may contain `{expressions}`, or a TypeScript expression in braces. A bare value such as `href=/x` is [WHIP2004](/errors/whip2004), and the same attribute twice is [WHIP3001](/errors/whip3001).

## Values that are not strings

::Sample(name="reference/attribute-values")

::Output(name="reference/attribute-values")

- `null`, `undefined` and `false` leave the attribute out.
- `true` writes it bare, as does an attribute written without a value, such as `required`.
- `aria-*` and `data-*` are the exception: they write "true" and "false", and only `null` or `undefined` leaves them out.

## Shorthand

::Sample(name="reference/shorthand")

::Output(name="reference/shorthand")

`({href})` is short for `(href={href})`.

## Conditional classes, style properties and spreads

::Sample(name="reference/class-style")

::Output(name="reference/class-style")

- `.active={on}` adds the class `active` when `on` is truthy. `class:active={on}`, as other template languages write it, is an ordinary attribute here, and the compiler warns with [WHIP3031](/errors/whip3031).
- `style:width={w}` sets one style property, escaped for a style context.
- `{...attrs}` spreads an object of attributes.

## Unsafe attributes

Expressions inside `script` and `style` elements and inside `on*` attributes such as `onclick` cannot be escaped safely. They are [WHIP4001](/errors/whip4001).

## Compiled result

Static markup becomes plain strings at compile time. Only values go through the runtime's escaping helpers, such as `$w.attr` for an attribute, which also leaves out `null`, `undefined` and `false`:

::Compiled(name="reference/attribute-values")
