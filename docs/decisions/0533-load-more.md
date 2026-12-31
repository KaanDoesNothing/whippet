# 0533: Load more and infinite scroll with `data-load-more`

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0530](0530-app-helpers-script.md).

## Decision

The page is server state and the button an ordinary action, so the pattern works without the helper:

```whip
@server
  state shown = 20
  load items = listItems(shown)
  action more()
    shown = shown + 20

ul#items
  @for item in items key item.id
    li {item.name}
@if items.length < total
  button#more(type="button" data-load-more="#items" disabled={pending(more)} on:click={more()}) Load more
```

`data-load-more` (an author-facing plain word, conventions.md) adds:

- **Infinite scroll:** an `IntersectionObserver` clicks the button when it comes within 200 px of the viewport,
  unless it is disabled, focused (a keyboard user presses Enter; loading on focus would load twice) or already
  loading. After each load the button is observed again, so a short page keeps loading until the viewport is full.
- **Announcement:** when the list (the attribute's selector, or the button's previous sibling) gains items, a polite
  status region says "More loaded: 20" (`data-loaded` replaces the words).
- **Focus:** stays on the button while it exists. When the last page removes it, focus moves to the first new item
  (given `tabindex="-1"`) instead of falling to the page.
- The button stays visible and usable: it is the fallback without `IntersectionObserver` and for keyboard users.

Keeping the page in state (`shown`) rather than appending HTML in the browser means a refresh, a push or a poll
renders the same list, and the morph keeps focus and scroll.

## Limits

- The whole list is rendered on each load; for thousands of rows use paging links instead.
- The button needs an `id` (or a stable position) so the morph keeps the same element.
