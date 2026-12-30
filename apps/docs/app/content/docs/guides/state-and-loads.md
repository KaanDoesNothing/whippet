---
title: State and loads
description: "What belongs in props, state, loads and client state, when each one runs, and what the browser can see."
imports:
  Callout: ../../../components/Callout.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

::Sample(name="guides/Inbox")

A live component has four kinds of values. Choosing the right one is most of the design.

| Kind | Set by | Lives | The browser |
| --- | --- | --- | --- |
| Prop (`folder`) | The caller | In the snapshot, signed | Can read it, cannot change it |
| State with a schema (`unreadOnly`) | Its initial value, then actions and `bind:` | In the snapshot, signed | Can read it and propose a new value, which the schema checks |
| State without a schema (`opened`) | Its initial value, then actions | In the snapshot, signed | Can read it, cannot change it |
| Load (`messages`, `unread`) | Its expression, before every render | Nowhere: computed again each time | Never sees it, except what the template writes |
| Client state | Its initial value, then handlers | In the browser | Owns it; the server never sees it |

## When each one runs

1. The first render runs the guard, the state initialisers, the loads and the template.
2. An action runs the guard, applies bindings, runs the action, then the loads and the template again.

So a load always shows current data, and an action never sees a load: it runs before them ([WHIP3013](/errors/whip3013) says so). Read what an action needs inside the action.

## Choosing

- **Use a load** for anything from the database. It is never stale and never sent to the browser, so it cannot leak or be forged.
- **Use state** for what the visitor is doing: a search query, a page number, a form, which row is open. Keep it small; it travels with every request.
- **Give state a schema** only when the browser should set it through `bind:`. Everything else stays server-only.
- **Use client state** for what the server does not care about: an open menu, a tab, a confirmation step. See [client state](/guides/client-state).

::Callout(title="State is signed, not encrypted" tone="warning")
  The visitor can read every prop and state value in the page. Keep ids and choices there, never secrets or other people's data. See [the snapshot](/concepts/snapshot).

## Refreshing

`action refresh()` has no body. Calling it re-runs the loads and renders again, which is all a checkbox bound to state needs: the binding sends the new value, and the loads use it.

## Await

Loads, initialisers and actions may use `await`. Loads run one after another, in order, and each sees the ones above it, as `unread` uses `messages` above.
