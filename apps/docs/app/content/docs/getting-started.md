---
title: Getting started
description: "Ways to start: the tutorial, a new project, or a template rendered from your own Elysia route."
imports:
  Callout: ../../components/Callout.whip
  Output: ../../components/Output.whip
  Sample: ../../components/Sample.whip
  Snippet: ../../components/Snippet.whip
---

::Callout(title="Not published yet" tone="warning")
  Whippet is an experiment, built out of curiosity to see what AI can do. It is not on npm, so you run it from a checkout of the repository.

There are three ways to start:

- **New to Whippet?** Follow the [tutorial](/tutorial): ten minutes from an empty folder to a live todo list.
- **Starting a project?** [Create a project](/create-a-project) with `create-whippet`: a minimal site, a content site with a blog, or an app with sign-in, ready for `bun run dev`.
- **Have an Elysia app?** Render templates from your own routes, as below, or mount a folder of pages: see [adding Whippet to an existing app](/guides/existing-app).
- **Have a Vite app?** Add the `whippet-lang/vite` plugin and render `.whip` and `.md` files through Vite: see [Vite](/guides/vite).

## A template in your own Elysia route

You need Bun 1.4.5 or later. Make a folder for the app next to a checkout of the repository, and add Elysia and the checkout's `whippet-lang` to it:

::Snippet(file="start/install.sh")

A component is one file. In the `hello` folder, save this as `views/Hello.whip`:

::Sample(name="start/views/Hello")

Let Bun import .whip files with a preload in `bunfig.toml`:

::Snippet(file="start/bunfig.toml")

Render it from an Elysia route. The secret signs the state of live components and must be at least 32 bytes:

::Snippet(file="start/server.ts")

Start it with a random secret:

::Snippet(file="start/run.sh")

Rendered with its default props, the component returns this HTML. The route above passes Ada instead of world:

::Output(name="start/views/Hello")

## Next

Read the [language reference](/reference/file-structure), starting with how a file is laid out, or try templates in the [playground](/playground).
