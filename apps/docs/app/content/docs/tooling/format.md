---
title: Formatting
description: "whippet fmt and the Prettier plugin: one canonical layout for every .whip file."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

::Callout(title="Not published yet" tone="warning")
  The formatter works in this repository but is not on npm. Formatting a file twice never changes it, which the test suite checks on every .whip file in the repository.

Whippet has one canonical layout for .whip files. `whippet fmt` rewrites files into it:

::Snippet(file="tooling/fmt.sh")

With `--check` it changes nothing, lists the files that are not formatted and exits with status 1 if there are any.

## With Prettier

The formatter is a Prettier plugin, prettier-plugin-whippet, and `whippet fmt` runs Prettier with it. To format .whip files together with the rest of a project, add the plugin to your Prettier config instead:

::Snippet(file="tooling/prettierrc.json")

Then `prettier --write .` and `prettier --check .` include .whip files, and editors that format with Prettier format them on save.

## What it does

- It prints every construct of the language in one way, with two-space indentation.
- Embedded TypeScript, from `@import` lines and `@props` types to expressions and `@server` code, is formatted by Prettier's own TypeScript printer, so it looks like the rest of your code.
- It keeps comments, text and literal HTML in text as they are.
- It writes a component call without props as `Banner`, not `Banner()`.
- It keeps an `on:` handler on its attribute line when you wrote it on one line, with statements separated by `; `. A handler you wrote over several lines stays a block: `{` on the attribute line, one statement per line one level deeper, and `}` on its own line.
- It only changes layout. A formatted file compiles to the same output as before.

Formatting twice changes nothing. The plugin is tested for this on its fixtures, every example, the UI kit, the starter templates, every page of this site and generated input.

## What it does not do

The formatter does not report problems. Lint rules belong to the [ESLint plugin](/tooling/eslint), and type errors to [whippet check](/tooling/check).
