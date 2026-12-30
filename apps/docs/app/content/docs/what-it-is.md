---
title: What it is, and when not to use it
description: What Whippet is for, what it is not for, and how far along it is.
imports:
  Callout: ../../components/Callout.whip
---

Whippet is a template language. One .whip file is one component. It compiles to a JavaScript module that renders HTML on the server, and it plugs into Elysia, a web framework for Bun.

## What it is for

- Server-rendered pages and admin tools where most of the work happens on the server.
- Pages that should work without JavaScript, and ship none unless they use live features.
- Teams who like Pug-style indentation but want TypeScript types and errors that point at a line and column.

Parts of a page can be **live**: a component whose state travels in a signed snapshot, with actions that run on the server and send back HTML. Small browser-only state, such as an open menu, is part of the language too. The [tutorial](/tutorial) builds a live todo list in ten minutes.

## When not to use it

::Callout(title="Not for production" tone="warning")
  Whippet is an experiment, made out of curiosity to see what AI can do. It has no users, no stable release and no security review. Expect breaking changes.

- You need something stable, supported and maintained. Use an established template engine or framework.
- You run on Node, Deno or another server framework. Only Bun and Elysia are planned.
- Your app is mostly client-side: offline support, client routing or rich editors. Whippet renders on the server.
- You need real-time push. WebSocket and server-sent events are not planned for version 1.
- You do not want indentation to carry meaning. Whippet's structure is its indentation.

## How it is built

The brief, the plan and every decision are in the repository. Each milestone ends with its acceptance checks passing and a review before the next one starts. Decisions that change the design are written down in docs/decisions instead of being made silently.
