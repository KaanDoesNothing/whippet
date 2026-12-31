---
title: Live queries
description: "listen db.posts in @server renders a component again whenever the posts table changes: ids only over the push channel, the guard checked again on every refresh."
imports:
  Snippet: ../../../components/Snippet.whip
---

A live query is a [load](/guides/state-and-loads) that stays current. Add `listen db.posts` to a live component, and every committed write to the posts table, from any page, API call, job or user, renders the component again in every open browser.

The blog API example's list of posts:

::Snippet(file="examples/blog-api/app/components/PostList.whip")

## How it works

1. `listen` accepts a model, or a table of your `defineData` object, besides topic strings. `listen db.posts` is the topic `model:posts`.
2. After a write commits, the [data layer](/guides/queries) publishes `model:posts` with `{ event, ids }` on the [real-time](/guides/real-time) hub. It never sends row data.
3. Each open page with the component gets a refresh through its push stream; bursts are coalesced to one refresh per 100 ms.
4. The browser asks for a refresh. The server runs the guard again, then the loads, for the current user, and the page morphs the new HTML in.

So the rows a user sees always come from the component's own query, run with their permissions, and a user who lost access is refused on the next change.

## Options

| Line                                        | Topic                      |
| ------------------------------------------- | -------------------------- |
| `listen db.posts`                           | `model:posts`              |
| `listen posts` (a model from `defineModel`) | `model:posts`              |
| `listen [db.posts, db.comments]`            | both                       |
| `listen [db.posts, "news"]`                 | a model and your own topic |

## Security

- The push channel carries the topic and the ids only. Rows reach the browser only through the refresh, which runs the guard and the loads like a first render.
- Topics are computed after the guard from props, `ctx` and imports, never from browser state.

## Limits

- A refresh happens on any change to the table, not only to rows the query returns; the render then shows the right rows. When a table changes very often, `publish()` a narrower topic yourself and listen to that.
- A model with `publish: false` cannot be listened to; the render fails with a message saying so.
- One process by default. With several processes, set a shared broker, as in [real-time](/guides/real-time).
