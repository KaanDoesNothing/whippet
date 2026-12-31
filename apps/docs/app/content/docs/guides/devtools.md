---
title: DevTools
description: "The in-browser panel of whippet dev: route and loads, component tree, live snapshots and actions, client state, routes, timings and build problems."
imports:
  Snippet: ../../../components/Snippet.whip
---

`whippet dev` adds a small panel to every page of your app. Open it with the **Whippet DevTools** button in the bottom right corner, or press `Shift+Alt+D`. It shows how the page you are looking at was made: the route and file, what each `@route` section loaded and how long it took, the components that rendered, the state of every live component and the actions it ran. It exists only in development.

::Snippet(file="devtools/dev.sh")

Start the dev server as usual (`whippet dev`), open a page and press the shortcut. A test in the repository (`examples/todo/test/devtools.e2e.ts`) opens it from the keyboard on the todo example, reads the route and the snapshot, adds a task and finds the action in the log.

## How it works

The panel has eleven tabs. Arrow keys move between them, `Escape` closes the panel and returns focus to the button.

- **Page:** the URL, the matched route pattern and file, its layouts, the params and query, and for each `@route` section what it loaded and how long it took, then the render time and the total, and the request's trace as a waterfall: every span (middleware, loads, queries, `cached()` lookups, fetches, render) with its start and duration. See [Observability](/guides/observability).
- **Components:** the components that rendered on the server, outermost layout first, with their render times. Live components are marked. Every file name is a button that opens the file in your editor.
- **Live:** each live component on the page with its decoded snapshot: state, props, identity, when it was issued and when it expires. Below, the action log with each action's component, name, status and time. The state follows every action.
- **Client:** each client component with the state the server rendered it with, and the stores saved in `localStorage` or `sessionStorage`.
- **Routes:** every page, server route and global middleware, with their files.
- **Requests:** the latest pages, actions and `/api` requests with their status, time and `Server-Timing`.
- **Emails:** the templates in `app/emails`, previewed with props from `app/emails/samples.ts`, and the messages the app sent in this session, which stay in the outbox (see [Email](/guides/email)).
- **Flags:** every feature flag with its rules, and buttons that turn one on or off for everyone or clear the override (see [Feature flags](/guides/feature-flags)).
- **Jobs:** how many jobs wait, run and failed, each with its attempts and last error, buttons to retry or delete failed jobs, and the events emitted lately (see [Queues and jobs](/guides/queues-and-jobs) and [Events](/guides/events)).
- **Data:** N+1 queries of recent requests: the statement, how often it ran, the request, the line that ran it and the `with(...)` to use instead (see [Database performance](/guides/database-performance)).
- **Problems:** the errors of the last build that failed, and the N+1 queries of the Data tab.

Pages also get a `Server-Timing` header in development (`load`, `render`, `total`), which the browser's own network tools show.

## Options

`whippet dev` has no options for the panel: it is always there in development and never anywhere else. **Open in editor** uses the editor in `$VISUAL` or `$EDITOR`, as `bun` itself does.

## Security

- The panel, its script and its endpoints under `/__whippet/devtools/` live in the dev server process. `whippet start`, a built server and `whippet build` output contain none of it; a test checks that.
- The endpoints answer only requests from this machine (a loopback address and a `localhost` host, which also stops DNS rebinding) sent by pages of the dev server itself (same origin). Opening a file needs a `POST` with the page's own `Origin`, and only opens files inside the project.
- The app process hands traces to the dev server only with a random token the dev server gives it at start.
- The panel builds everything with DOM calls and text, never from HTML strings, and loads its script and stylesheet from the dev server, so it works under a strict Content Security Policy.

## Limits

- Snapshots are decoded in the browser without checking their signature: the panel shows what the page holds. The server still checks every action.
- Client components show the state the server rendered them with, not their current values; persisted stores show their current values.
- The trace of a page is kept for the last 50 pages, the request log for the last 100 requests.
