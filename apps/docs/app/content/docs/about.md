---
title: About this site
description: How this site is built, and why it is an experiment.
imports:
  Callout: ../../components/Callout.whip
---

::Callout(title="Made out of curiosity" tone="warning")
  Whippet is an experiment to see what AI can do. The design brief, compiler, tests and this site are written with Claude Code, an AI coding tool, and reviewed by a person at each milestone. It is not a product, has no stable release and should not be used in production.

## Built with Whippet

This site is a Whippet project in `apps/docs`, built with `whippet build --prerender` like any other. The guides and references are Markdown files of a content collection under `apps/docs/app/content/docs`, rendered by one catch-all page; the home page, the error pages and the lint rule pages are `.whip` templates under `apps/docs/app/pages`, filled from data. Every page is prerendered to static HTML by the same framework that apps use. Writing the site in Whippet is a way to find gaps in the language and the framework early.

Every example is a file under `apps/docs/src/samples`. The build compiles each one, renders the ones that show output, and checks that each error example reports its code. If an example and the compiler disagree, the build fails.

## Site script

Search, copy buttons and the theme toggle use one small hand-written script. It belongs to this site and is not Whippet's browser runtime. Pages work without it.

## For tools and agents

Each page has a Markdown version: add .md to its address. [llms.txt](/llms.txt) lists them all.
