---
title: Coming from htmx
description: "htmx swaps HTML from endpoints you write; Whippet re-renders a component from its state. How a live search looks in each."
imports:
  Sample: ../../../components/Sample.whip
---

htmx and Whippet both send HTML over the wire instead of JSON. With htmx, you write endpoints that return fragments, and attributes say where to put them. With Whippet, you write one component with its state, and the framework sends it back whole after each action.

A live search in htmx needs a page and an endpoint:

```html
<input type="search" name="q"
       hx-get="/search" hx-trigger="input changed delay:300ms"
       hx-target="#results" hx-indicator="#results">
<ul id="results"></ul>
```

```ts
// GET /search?q=...: returns the list items, escaped by hand.
app.get("/search", ({ query }) =>
  searchPeople(query.q ?? "").map((name) => `<li>${escapeHtml(name)}</li>`).join("") || "<li>Nobody matches.</li>",
);
```

In Whippet it is one component:

::Sample(name="coming-from/Search")

The htmx code is shown for comparison and is not checked. The Whippet is compiled and type-checked when this site is built.

## What maps to what

| htmx | Whippet |
| --- | --- |
| `hx-get`, `hx-post` to an endpoint | `on:event={action()}`: the action is the endpoint |
| Endpoint returning a fragment | The component renders again; no fragment to keep in step with the page |
| `hx-target`, `hx-swap` | Always the component itself, morphed |
| `hx-trigger="... delay:300ms"` | `on:input.debounce.300ms` |
| Form values in the request | `bind:value` on state with a `t` schema, checked on the server |
| `hx-indicator` | `pending()` |
| `HX-Trigger` response header | `dispatch(event, detail)` |
| `hx-boost` | [Smooth navigation](/guides/navigation) |

## Different

- **State.** htmx keeps state in the DOM and the URL, and each endpoint reads what it needs from the request. Whippet keeps the component's state in a signed snapshot, so an action sees the query, the page and the sort together.
- **One template.** With htmx, the full page and the fragment often render the same list in two places. A Whippet component is rendered the same way the first time and after every action.
- **Checks you do not write.** Each action request is checked for origin, signature, expiry and schemas before your code runs. See [one click](/concepts/one-click).
- **Morphing by default.** Focus, the cursor and typed text survive every update. htmx needs an extension for that.

## What htmx does that Whippet does not

- htmx works with any backend and any template language, in about 14 KB. Whippet needs Bun and Elysia.
- htmx can target any element on the page, use WebSockets and server-sent events, and poll. Whippet updates only the component that acted, and has no push.
- htmx is mature and widely used. Whippet is an experiment.
