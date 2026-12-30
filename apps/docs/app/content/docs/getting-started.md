---
title: Getting started
description: What works in milestone 1 and how to try it from the repository.
imports:
  Callout: ../../components/Callout.whip
  Output: ../../components/Output.whip
  Sample: ../../components/Sample.whip
  Snippet: ../../components/Snippet.whip
---

::Callout(title="Milestone 1 only" tone="warning")
  Whippet is an unfinished experiment and is not published. You can try it from the repository. The ten-minute tutorial that ends with a live todo list arrives with live components in a later milestone.

This page renders a template from your own Elysia route, which is how milestone 1 works. Since milestone 3, a project can also be a folder of pages served by `whippet dev`: see [pages and routing](/guides/routing) and `examples/site` in the repository.

**Starting a new project?** [Create a project](/create-a-project) with `create-whippet`: it writes a minimal site, a content site with a blog or an app with sign-in, ready for `bun run dev`.

## What works in milestone 1

- Compiling .whip files to ES modules that render HTML, with every static feature in the reference: elements, attributes, text, `@if`, `@for`, `@match`, `@let`, components and slots.
- Escaping by context: text, attributes, URLs, style values and JSON.
- Errors with a code, a line and column, a code frame and usually a suggestion. Each code has a page under [error codes](/errors).
- Importing .whip files in Bun, and rendering them from an Elysia route with `render`.

Live features such as `@server`, `@client`, `on:`, `bind:`, `show` and `pending` work too: see [examples/todo](https://github.com/KaanDoesNothing/whippet/tree/main/examples/todo) and the [client state](/guides/client-state) guide.

## Try it from the repository

You need Bun 1.4.5 or later. Install the workspace from a checkout of the repository:

::Snippet(file="start/install.sh")

A component is one file. Save this as `views/Hello.whip`:

::Sample(name="start/Hello")

Let Bun import .whip files with a preload in `bunfig.toml`:

::Snippet(file="start/bunfig.toml")

Render it from an Elysia route. The secret signs live component state in later milestones and must be at least 32 bytes:

::Snippet(file="start/server.ts")

Start it with a random secret:

::Snippet(file="start/run.sh")

Rendered with its default props, the component returns this HTML. The route above passes Ada instead of world:

::Output(name="start/Hello")

## Next

Read the [language reference](/reference/file-structure), starting with how a file is laid out.
