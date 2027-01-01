---
title: Testing
description: "whippet-lang/test: render a component, run the whole app in memory, sign a visitor in and call actions of live components, all with bun test."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

`whippet-lang/test` gives `bun test` four helpers: `renderComponent` renders one component, `createTestApp` runs the whole app in memory as one visitor with cookies, `signIn` gives that visitor a session, and `callAction` calls an action of a live component through the real endpoint. Every sample on this page is a file of a small project that runs with the docs' own tests.

::Snippet(file="testing/test/counter.test.ts")

## Setup

Tests import `.whip` files, so register the loader before they run:

::Snippet(file="testing/bunfig.toml")

::Snippet(file="testing/preload.ts")

Then run them:

::Snippet(file="testing/test.sh")

## How it works

### One component

`renderComponent(Component, props, options)` calls the component's real `render`, so escaping, defaults and control flow are tested as they run. It returns the HTML and a small query API: `text(selector)`, `get(selector)`, `find(selector)`, `has(selector)` and `attr(selector, name)`, with CSS selectors.

::Snippet(file="testing/test/greeting.test.ts")

Assert on small pieces, so a change to an unrelated attribute does not break the test.

### The whole app in memory

`createTestApp({ root })` loads `whippet.config.ts` and builds the app the way `whippet dev` does. `app.handle(request)` answers one `Request` with nothing added. `app.fetch(path)` and `app.page(path)` answer as a visitor: they send and keep cookies, and add the app's `Origin` to `POST` requests, as a browser on the page would. `signIn(app, session)` writes a session through the app's own session store, so the next requests are signed in.

::Snippet(file="testing/test/pages.test.ts")

### Actions of live components

`callAction(app, "/account", "add", [1])` renders the page as the visitor, takes the live component's signed snapshot from the HTML, and posts the action to the app's action endpoint. Guards, argument schemas, identity checks and expiry all run. The result has the `status`, the new `state`, the new HTML as `view`, and the `events`, `errors`, `redirect` or `error` the action produced. Pass the result as the target of the next call to continue with its new snapshot, as the browser does.

### In a real browser

The browser runtime, morphing and focus need a browser. Test them in Chromium with Playwright, against the test app on a free port:

::Snippet(file="testing/test/counter.e2e.ts")

Name browser tests `*.e2e.ts`. `bun test` does not pick them up by itself, so the fast run stays fast, and you run them by path.

- Use one browser context per test: a new context is a new visitor, with no cookies.
- With [accounts](/guides/accounts), sign each person in once through the sign-in page and give later contexts its cookies with `browser.newContext({ storageState })`: every browser of a test is one client, and the accounts rate limit counts sign-ins per client and per address.
- Find elements by role and label, as a person would. Tests then also catch a missing label.
- After an action, poll for the result: the answer arrives asynchronously.
- Check accessibility with `@axe-core/playwright` in the same test.
- To test Firefox and Safari's engine as well, import `firefox` or `webkit` from `playwright` in place of
  `chromium` (install them once with `bunx playwright install firefox webkit`). Whippet's own browser tests run in
  all three.

## Options

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `renderComponent(…, { context })` | object | `{}` | `{ context: { user: null } }` |
| `renderComponent(…, { session })` | `Session` or `null` | `null` | `{ session: { userId: 1 } }` |
| `renderComponent(…, { children, slots })` | HTML strings | none | `{ children: "<p>Hi</p>" }` |
| `renderComponent(…, { page })` | boolean | `false` | `{ page: true }` renders with `@whippetHead` |
| `createTestApp({ root })` | string | required | `join(import.meta.dir, "..")` |
| `createTestApp({ config })` | partial config | none | `{ config: { navigation: false } }` |
| `createTestApp({ origin })` | string | `"http://localhost"` | `{ origin: "https://example.test" }` |
| `callAction(…, { as })` | `Session` | none | `{ as: { userId: 1 } }` signs in first |
| `callAction(…, { bindings })` | object | none | `{ bindings: { draft: "Milk" } }` |

`createTestApp` sets `WHIPPET_SECRET` to a test secret when the environment has none, and gives the test secret to a config whose `secret` is empty, as it is when an earlier test of the run imported `whippet.config.ts` before the variable was set.

## Security

`createTestApp` adds one route, `POST /__whippet/test/session`, that `signIn` uses to write the session. Only test apps have it: `whippet dev`, `whippet start` and a built server never do.

## Limits

- The query API reads HTML with Bun's `HTMLRewriter`: tag, class, id, attribute and descendant selectors work; sibling combinators (`+`, `~`) do not.
- `callAction` sends `bind:` values only when you pass `bindings`; it does not read form fields from the page.
- Client components (`@client`) run in the browser only; test them with Playwright.

::Callout(title="Real tests to copy from" tone="tip")
  `examples/todo/test` in the repository tests a live list in Chromium: focus while results update, fast typing, overlapping actions, network failure, a new build under an open page, and axe.

`whippet check` type-checks every template and the TypeScript around it. Run it in CI next to the tests; see [whippet check](/tooling/check).
