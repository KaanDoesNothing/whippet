---
title: whippet check
description: Type checking for templates, and typed props for TypeScript files that render them.
imports:
  Callout: ../../../components/Callout.whip
  Message: ../../../components/Message.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

::Callout(title="Not published yet" tone="warning")
  `whippet check` works in this repository but whippet-lang is not on npm. The example output on this page is real: the site runs the checker on every example when it is built. Live sections (`@server`, `@client`) are only loosely typed until milestones 5 and 6.

`whippet check` type-checks your templates. It reads the project's `tsconfig.json`, checks every expression in every .whip file in its real scope, and reports each problem at its line and column in the .whip file.

::Snippet(file="tooling/check.sh")

It exits with status 1 when it finds an error, so it can run in CI.

## What it checks

- Every compiler error, the same ones the Bun loader reports. Each has a page under [error codes](/errors).
- Every embedded expression, with the names that are in scope where it is written: props, `@let` names, loop variables, `@component` parameters and imports.
- Component calls: a misspelled prop, a missing required prop or a value of the wrong type is an error on that attribute.
- TypeScript files that render templates, through generated declarations. See typed props below.

## A misspelled prop

This component takes a required `name`:

::Sample(name="tooling/Greeting")

This call misspells it:

::Sample(name="errors/WHIP5002")

The Bun loader compiles it without complaint, because templates are not type-checked when they load. `whippet check` reports it as [WHIP5002](/errors/whip5002):

::Message(name="errors/WHIP5002")

A missing required prop is [WHIP5003](/errors/whip5003), and any other type error is [WHIP5001](/errors/whip5001), with TypeScript's own message.

## Typed props in TypeScript files

A route written in TypeScript renders templates too, and should get the same check. `whippet check` and `whippet types` write a declaration for each .whip file into `.whippet/types`, so `views/Greeting.whip` gets `.whippet/types/views/Greeting.d.whip.ts`. TypeScript finds these files with two compiler options in `tsconfig.json`:

::Snippet(file="tooling/tsconfig-types.json")

- `allowArbitraryExtensions` lets a file named `Greeting.d.whip.ts` describe the module `Greeting.whip`.
- `rootDirs` makes TypeScript treat `.whippet/types` as if it were the project folder, so each declaration sits next to its template.

Now `render` checks the props it is given:

::Snippet(file="tooling/route.ts")

The declarations are generated, so add `.whippet/` to `.gitignore`. Run `whippet types` before `tsc` when you run `tsc` on its own.

## How it works

The compiler turns each template into a hidden TypeScript module, its shadow, in which every expression sits in its real scope and every component call is an object literal checked against that component's props. A table maps each position in the shadow back to the template, which is how TypeScript's errors land on the right .whip line and column. The ESLint plugin reads the same shadow.

`typescript` is an optional peer dependency of whippet-lang. Only `whippet check` and `whippet types` use it; rendering never does.
