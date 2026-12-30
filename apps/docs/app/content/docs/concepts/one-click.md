---
title: One click, browser to server and back
description: "What happens when a visitor clicks a live component: the request, the checks and the answer."
imports:
  Callout: ../../../components/Callout.whip
  OneClick: ../../../components/OneClick.whip
  Snippet: ../../../components/Snippet.whip
---

This page follows one click on a live component from the browser to the server and back. The component is the todo list from the project brief:

::Snippet(file="concepts/todos-server.txt")

Step through one click below, then read each part in detail. The walkthrough is a small Whippet island: client state, compiled ahead of time, like any [@client](/reference/client) component.

::OneClick

## 1. The first render

A page that uses the component renders on the server like any other. When the renderer reaches the live component, it runs, in this order:

1. **The guard.** `requireUser(ctx)` redirects a signed-out visitor; nothing else runs for them.
2. **The state initialisers**, once: `draft` is `""`, `page` is 1.
3. **The loads**: `todos` is read from the database.
4. **The template**, with state and loads.

The HTML is wrapped in one element that carries the signed [snapshot](/concepts/snapshot) and the component id. It has `display: contents`, so it does not change the layout.

::Callout(title="One live component cannot hold another" tone="note")
  Rendering a live component inside another is an error, because the outer one re-renders on every action and would create a new inner one each time, with its state lost. Put them side by side, or make one of them a plain component.

## 2. The click

The visitor types "Buy milk" and presses the button. The browser runtime sends one request, with the snapshot, the values of `bind:` inputs that changed, the action name and its arguments:

::Snippet(file="concepts/action-request.json")

It goes as `POST /_whippet` (the plugin's `path` option) with `content-type: application/json`. Requests of one component are queued, so a second click waits for the first answer.

## 3. The checks

The server trusts nothing in the request. It checks, in this order, and stops at the first failure:

| Check | On failure |
| --- | --- |
| The request comes from the app's own pages (`Sec-Fetch-Site`, `Origin`), even when `crossSite` is off for the rest of the app | 403 |
| The body is at most `live.maxBody` bytes, counted as they arrive | 413 |
| The body is a JSON object, and the snapshot's signature is valid under one of the keys | 400 |
| The snapshot has not expired, and comes from this build | 409, and the page reloads |
| The snapshot's identity is the current request's | 403 |
| Every binding names schema-backed state by a declared path, and the new value matches its schema | 400, or 422 for a value that does not match |
| The action is one the component declares. Names such as `constructor`, `__proto__` and `toString` never are. | 400 |
| There is one argument per parameter, each matching its `t` schema | 422 |
| The `live.rateLimit` hook, if given, allows it | 429 |
| The guard passes | 403 for `Forbidden`, or a redirect |

In production, every refusal and every error answers with a generic message and an id; the details go to the server log under that id.

## 4. The action, the loads, the render

Only now does the action run, with the bound state. `add()` creates the todo and sets `draft` to `""`. Then the loads run again, so `todos` includes the new one, and the template renders. The new state is checked against its schemas and signed into a fresh snapshot, with the same instance id and a new expiry:

::Snippet(file="concepts/action-response.json")

- `errors` holds what `fail()` recorded, the first message per key. The template shows it as `errors.draft` until the next action.
- `events` holds what `dispatch()` sent; the browser fires them as DOM events on the component.
- `redirect()` in the guard or the action answers `{"redirect": "/login"}` instead, and the browser navigates.

## 5. Back in the browser

The runtime morphs the component's HTML into the page, keeping focus, the text selection, scroll positions and anything typed since the request left. It keeps the new snapshot for the next action. A network failure shows a message that can be dismissed, and keeps the input.

## Configuration

::Snippet(file="concepts/live-options.ts")
