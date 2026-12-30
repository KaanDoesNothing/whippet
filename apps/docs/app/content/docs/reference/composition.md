---
title: Composition
description: Components, @children, @slot and @render, @component and @doctype.
imports:
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

## Components, @children, @slot and @render

A component is a .whip file, imported with `@import` and called by its capitalized name with attributes as props. This is `Card.whip`:

::Sample(name="reference/Card")

And this calls it:

::Sample(name="reference/slots")

::Output(name="reference/slots")

Lines indented below a component call are its default content, which the component outputs with `@children`. `@slot name` provides named content, which the component outputs with `@render name`.

## @component

::Sample(name="reference/local-component")

::Output(name="reference/local-component")

`@component Name(props)` declares a small stateless component used only in its file.

## @doctype

::Sample(name="reference/doctype")

::Output(name="reference/doctype")

`@doctype` writes the HTML doctype. Layouts usually start with it and output the page with `@children`.
