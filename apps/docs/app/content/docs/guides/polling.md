---
title: Polling
description: "Refresh a live component on an interval with refresh every 30s in @server: paused while the tab is hidden, slower after errors, through the same path as server push."
imports:
  Snippet: ../../../components/Snippet.whip
---

Some data changes where the app cannot see it: a price from another service, a queue length, a build status. A `refresh every 30s` line in `@server` makes the browser load and render the component again on that interval, while the tab is visible.

The todo example's `/helpers/feed` page refreshes every second, so you can watch the render count grow:

::Snippet(file="examples/todo/app/components/helpers/Feed.whip")

When the app does know when data changes, prefer [server push](/guides/real-time) with `listen` and `publish()`: nothing is sent until there is news.

## How it works

1. The server writes the interval on the component's root. The page loads a small helper script that runs one timer per polling component.
2. When the timer fires, the browser sends a refresh to the action endpoint, exactly like a push does: the server checks the snapshot and the guard, runs the loads and renders, and the page morphs the new HTML in. Focus, the caret and typed text stay.
3. While the tab is hidden or the browser is offline, nothing is sent. One refresh goes out as soon as the tab is visible or the connection is back.
4. A failed refresh (no answer, or an error) doubles the wait, up to ten intervals or ten minutes, whichever is shorter. The first success goes back to the interval.
5. Any refresh, from the timer or from a push, starts the interval again.

## Options

| Line | Effect |
| --- | --- |
| `refresh every 30` or `refresh every 30s` | Every 30 seconds. |
| `refresh every 5m` | Every 5 minutes. |
| `refresh every 1h` | Every hour. |

The interval is a whole number from one second to one day, and a component has one `refresh` line. Anything else is [WHIP2008](/errors/whip2008).

## Security

A refresh is checked like an action: the snapshot's signature, expiry and identity, then the guard. A visitor whose session ended gets the login page or a reload, as on their next click. Refreshes go through the `live.rateLimit` hook with an empty action name.

## Limits

- Each refresh renders the whole component on the server; many visitors polling a heavy component every few seconds add up. Pick the longest interval that is still useful.
- The interval is fixed in the template.
