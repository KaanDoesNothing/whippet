---
title: Navigation
description: "Smooth page changes without a full load: the navigation option, data-persist, data-reload, data-prefetch, history, focus and the events."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

With `navigation` on, links and GET forms on your site change pages without a full load, like a single-page app. Routing stays on the server: the browser fetches the next page exactly as it would load it, then swaps it in place. Without JavaScript, or when anything goes wrong, links are plain links.

::Snippet(file="examples/navigation/whippet.config.ts")

`navigation: true` uses the defaults. Pages need `@whippetHead` in their layout, which then links a small script (about 5 kB gzipped) on every page, including pages without live components.

## How it works

### What happens on a click

1. A same-origin link to a page (not a file), clicked without a modifier key, is fetched with the header `x-whippet-navigate: 1`. Redirects are followed and the final URL is shown.
2. New stylesheets are loaded first, so nothing shows unstyled. Then the `<body>` is replaced, and the title, meta tags and other head elements follow the new page. Scripts both pages share do not run again.
3. Live components and islands of the new page start as on a full load. [Shared stores](/guides/shared-stores) keep their values.
4. Scroll goes to the top (or to the `#hash` target), focus moves to the main heading, and the new title is announced to screen readers.

GET forms work the same way, with their fields in the query string. POST forms always submit normally.

### Pages that stream

A page with [deferred loads](/guides/streaming) shows as soon as its first part arrives, with each `@await` block's `@pending` content, as on a full load. Steps 2 to 4 happen then, and the progress bar ends. Each block's content takes its place when its load finishes, and live and client components inside it start, as do scripts written inside it. Clicking another link before then stops the page's response: none of its late content lands on the next page.

When the `#hash` target is inside late content, focus goes to the main heading first; when the target arrives, the page scrolls to it and focus moves to it. Back and forward to a streamed page that is fetched again restore the scroll position as the content arrives, once the page is tall enough to reach it. In both cases, once the visitor scrolls, presses a key, touches or clicks, the page stays where they put it.

A prefetched streamed page keeps its response open for 3 seconds after its first part arrived. Clicked later, it is fetched again, so a page that is only hovered never ties up a connection.

### Keep an element across pages

Mark it with `data-persist` and a name. When the next page has an element with the same name, the current one is kept, with its state: a playing audio element, an open sidebar, a live component that keeps counting.

::Snippet(file="examples/navigation/app/pages/_layout.whip")

### When it loads fully instead

Navigation falls back to a normal load when the answer is not HTML, is a `409`, comes from another origin, comes from a page served without Whippet, or was rendered by **another build** of your app (after a deploy, the next click loads fresh code). A network error also falls back. Error pages such as your `404.whip` are shown in place, as a full load would show them.

### Back, forward and scroll

Back and forward show the page as you left it, from a small in-memory cache, and restore its scroll position. A page that left the cache is fetched again, and so is a streamed page left before all its content arrived.

### Events

| Event on `document` | When |
| --- | --- |
| `whippet:navigate` | Before a link or form navigation. Call `preventDefault()` to stay on the page. |
| `whippet:navigated` | After the new page is in place. `detail.url` is the URL shown. Use it for analytics. |

## Options

`navigation` in `whippet.config.ts`; `navigation: true` uses the defaults.

| Option | Default | Effect |
| --- | --- | --- |
| `prefetch` | `"hover"` | `"hover"`: fetch a link when the pointer rests on it, it gets keyboard focus, or it is pressed. `"viewport"`: also when it scrolls into view. `false`: only links marked `data-prefetch`. |
| `progress` | `true` | A thin bar at the top when a page takes longer than 150 ms. |
| `cache` | `10` | How many pages back/forward and prefetch keep, `0` to `50`. |

### Opting out and in

| Attribute | On | Effect |
| --- | --- | --- |
| `data-reload` | a link, a form, or any ancestor | Always a full load. |
| `data-prefetch="viewport"` | a link | Fetch it as soon as it scrolls into view. |
| `data-prefetch="hover"` | a link | Fetch it on hover even with `prefetch: false`. |
| `data-prefetch="false"` | a link | Never fetch it ahead. |

Links with `target` or `download`, links to other sites, files such as `.pdf`, and links clicked with Ctrl, Cmd, Shift or Alt are left to the browser. A hash link on the same page only scrolls.

## Security

Navigation evaluates nothing from strings and styles its progress bar through the CSSOM, so it works under `script-src 'self'` and `style-src 'self'` without `unsafe-eval` or `unsafe-inline`. Change the colour of the bar with the CSS custom property `--whippet-progress-color`.

A page rendered by another build of your app, or served from another origin, is loaded fully, so a click after a deploy always runs fresh code.

## Limits

- The script (about 5.5 kB gzipped) is linked on every page, including pages without live components. Code few pages need (view transitions with named elements, the color mode, SPA shells, the progress bar, streamed pages, typed values kept for back and forward) comes in small files loaded only when a page needs them.
- POST forms always submit normally.
- Links with `target` or `download`, links to other sites, files such as `.pdf`, and links clicked with a modifier key are left to the browser.
