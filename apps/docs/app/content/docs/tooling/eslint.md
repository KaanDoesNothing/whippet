---
title: ESLint plugin
description: Setup, the recommended config, and every rule of eslint-plugin-whippet.
imports:
  Callout: ../../../components/Callout.whip
  LintRules: ../../../components/LintRules.whip
  Snippet: ../../../components/Snippet.whip
---

::Callout(title="Not published yet" tone="warning")
  The plugin works in this repository but is not on npm, and rules may still change before a first release.

eslint-plugin-whippet lets ESLint read .whip files. Its parser exposes both the template tree and the embedded TypeScript with their original positions, so template rules and ESLint's own rules report at the right line and column.

## Setup

::Snippet(file="tooling/install-lint.sh")

Add the recommended config to `eslint.config.ts`:

::Snippet(file="tooling/eslint-recommended.ts")

It sets the parser for .whip files and turns on the recommended rules. Core rules such as `no-unused-vars` work inside expressions and actions. A name the compiler proves is used, such as state that only the markup reads, is not reported as unused.

## Rules

::LintRules

Each rule's page shows code the rule reports and code it accepts. Both are run through ESLint with the plugin when this site is built, and the messages shown are the ones ESLint printed.

## Changing a rule's level

Rule names start with `whippet/`. Add a config object after the recommended one:

::Snippet(file="tooling/eslint-custom.ts")

## What it does not check

Formatting belongs to Prettier, through the [Prettier plugin](/tooling/format). Type errors, such as a misspelled prop, belong to [whippet check](/tooling/check).
