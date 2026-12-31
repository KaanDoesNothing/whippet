---
title: Load more and infinite scroll
description: "Paged lists in live components: an action that shows the next page, a Load more button that also loads on scroll, announced to screen readers and keeping focus."
imports:
  Snippet: ../../../components/Snippet.whip
---

A long list shows its first page and grows on request. Keep the number of items shown in server state, and let an action raise it. A **Load more** button calls the action; add `data-load-more` and the button also loads by itself when it scrolls into view, which makes the list scroll on without end.

The todo example's `/helpers/feed` page:

::Snippet(file="examples/todo/app/components/helpers/Feed.whip")

- `state shown = 10` is how many items the page shows. `more()` adds ten; `load items = feedItems(shown)` reads them.
- The button exists only while there is more to show, and is disabled while a load runs.
- `data-load-more="#items"` names the list, so the helper can count what arrived.

## How it works

1. Pressing the button runs `more()` like any action: the server renders the longer list and the page morphs it in place, so focus, the scroll position and typed text stay.
2. With `data-load-more`, the browser watches the button with an `IntersectionObserver`. When it comes within 200 pixels of the viewport, the helper clicks it, unless it is disabled, already loading, or focused (a keyboard user presses Enter instead, so a focused button is not loaded twice).
3. When the list gains items, screen readers hear "More loaded: 10". Focus stays on the button. When the last page removes the button, focus moves to the first new item rather than to the top of the page.
4. After each load the helper looks again, so a page that is still too short to fill the screen keeps loading.

Because the page is state, a refresh, a push or a poll renders the same longer list. Without the helper script, or without `IntersectionObserver`, the button still works.

## Options

| Attribute | Default | Effect |
| --- | --- | --- |
| `data-load-more` | the button's previous sibling | On the button. Its value is a CSS selector of the list. |
| `data-loaded` | "More loaded:" in the page's language | On the button. The words before the number in the announcement. |

Give the button an `id`, so the morph keeps the same element and its focus.

## Limits

- Every load renders the whole list again on the server. For thousands of rows, use paging links instead.
- Loading on scroll can hide a footer from people who scroll; keep important links above the list or in the navigation.
