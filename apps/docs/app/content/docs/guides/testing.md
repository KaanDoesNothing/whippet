---
title: Testing
description: "Unit-test components with bun test, test pages and routes in memory, and test live components in a browser with Playwright."
imports:
  Callout: ../../../components/Callout.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

Three levels, from fast to thorough: a component on its own, the whole app in memory, and the app in a real browser. All of them run with `bun test`.

::Snippet(file="framework/test.sh")

## Setup

Tests import `.whip` files, so register the loader before they run:

::Snippet(file="framework/bunfig.toml")

::Snippet(file="framework/preload.ts")

## A component on its own

A compiled component is a module with a `render(props, options)` function that returns HTML. No server and no browser are needed. This is `app/components/Greeting.whip`:

::Sample(name="framework/app/components/Greeting")

::Snippet(file="framework/test/greeting.test.ts")

`render` is the same function the app calls, so escaping, defaults and control flow are tested as they run. Assert on small pieces of the HTML, so a change to an unrelated attribute does not break the test.

## Pages and routes in memory

`createApp` builds the app the way `whippet dev` does. `app.handle(request)` answers a `Request` without opening a port, with routing, layouts, guards, sessions and redirects:

::Snippet(file="framework/test/pages.test.ts")

## Live components in a browser

An action needs the browser runtime: the snapshot, the bindings, the morph. Test it in Chromium with Playwright, against the app on a free port:

::Snippet(file="framework/test/sign-in.e2e.ts")

Name browser tests `*.e2e.ts`. `bun test` does not pick them up by itself, so the fast run stays fast, and you run them by path.

- Use one browser context per test: a new context is a new visitor, with no cookies.
- Find elements by role and label, as a person would. Tests then also catch a missing label.
- After an action, poll for the result: the answer arrives asynchronously.
- Check accessibility with `@axe-core/playwright` in the same test.

::Callout(title="Real tests to copy from" tone="tip")
  `examples/todo/test` in the repository tests a live list this way: focus while results update, fast typing, overlapping actions, network failure, a new build under an open page, and axe. The [tutorial](/tutorial) has its own test that generates a project, copies in the tutorial's files, and uses the list in Chromium.

## Types

`whippet check` type-checks every template and the TypeScript around it, props included. Run it in CI next to the tests; see [whippet check](/tooling/check).
