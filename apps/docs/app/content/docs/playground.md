---
title: Playground
description: "Edit a template and see its HTML, syntax tree and generated code: run the playground locally, or read a worked example."
imports:
  Callout: ../../components/Callout.whip
  Compiled: ../../components/Compiled.whip
  Output: ../../components/Output.whip
  Sample: ../../components/Sample.whip
  Snippet: ../../components/Snippet.whip
  Tree: ../../components/Tree.whip
---

The playground is a page where you edit a template and see, as you type, the HTML it renders, its syntax tree, the module the compiler generates and its browser code. Compiler errors show with their code frames.

## Run it

The playground is a small Whippet app in the repository, `apps/playground`. It is not hosted anywhere yet, so run it on your machine:

::Snippet(file="playground/run.sh")

::Callout(title="Why it needs a server" tone="note")
  The compiler uses a native TypeScript parser, which does not run in a browser, and this docs site is static files. So the playground compiles on its own server, in a live component. It never runs your template there: the HTML is rendered in your browser, inside a sandboxed frame that cannot reach the playground page. Templates are limited to 8000 characters, and each visitor to a burst of compiles.

The playground itself is written in Whippet: one live component whose state is the template, and a load that compiles it.

## What it shows

This template:

::Sample(name="playground/Hello")

### HTML

What the component renders with its default props:

::Output(name="playground/Hello")

### Syntax tree

What the parser reads, one node per line, without positions. The parser recovers from errors, so the playground shows a tree even for a broken template:

::Tree(name="playground/Hello")

### Generated code

The ES module the compiler writes. Static markup is already a string; only values go through the runtime's escaping helpers:

::Compiled(name="playground/Hello")

Every view on this page was produced by the real compiler when the site was built.
