---
title: File structure
description: Sections, indentation, comments, @import and @props.
imports:
  Compiled: ../../../components/Compiled.whip
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

::Sample(name="reference/structure")

One file is one component, named after the file: `Hello.whip` is the component `Hello`. It renders:

::Output(name="reference/structure")

## Sections

Sections come in this order, and all are optional. Each may appear once.

1. `@import`: standard ES import statements, including `import type`.
2. `@props`: typed inputs with optional defaults.
3. `@route`: params and query schemas and data loads, in pages only. See [pages and routing](/guides/routing).
4. `@server`: makes the component live. See [@server](/reference/server).
5. `@client`: browser-only state. See [@client](/reference/client).
6. `@style`: the component's CSS, scoped by default. See [@style](/reference/style).
7. Markup: everything else.

A section out of order, or repeated, is [WHIP2002](/errors/whip2002).

## Indentation

Nesting is shown by indentation of exactly two spaces per level. A tab is [WHIP1001](/errors/whip1001), an odd number of spaces is [WHIP1002](/errors/whip1002), and a line indented too far is [WHIP1003](/errors/whip1003).

An expression or parameter list may continue over several lines until its brackets close. An unclosed bracket or string is [WHIP1004](/errors/whip1004).

## Comments

Lines starting with `//` are comments. They are not output.

## Props

::Sample(name="reference/props")

Each prop is `name: Type`, optionally followed by `= default`. The type is TypeScript. Defaults are applied when the caller leaves the prop out. With its defaults, the component renders:

::Output(name="reference/props")

A prop without a colon or type is [WHIP2008](/errors/whip2008).

## Imports

`@import` takes any ES import statement. A default import of a .whip file is a component; anything else is an ordinary module. An invalid statement is [WHIP2009](/errors/whip2009).

## Compiled result

Every file compiles to one ES module whose default export is the component. Props become a type and a destructuring with the defaults:

::Compiled(name="reference/props")
