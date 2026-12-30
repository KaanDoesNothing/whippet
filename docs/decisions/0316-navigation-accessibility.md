# 0316: Focus, announcement and progress after a swap

**Status:** accepted, 2026-12-30. Part of [0011](0011-navigation-spa-effect.md).

- **Focus** moves (without scrolling) to the element the URL's hash names, else the first `h1` or `h2` in `main`,
  else `main`, else the first `h1`, else `body`. An element that cannot take focus gets `tabindex="-1"`, which keeps
  it out of the Tab order. Turbo and Livewire leave focus on the clicked link, which a screen reader then reads as
  if nothing happened.
- **Announcement:** the new `document.title`, in one `aria-live="polite"` region, visually hidden, created once and
  moved into each new body. It is emptied first and filled on the next frame, so the same title twice is still
  read. Only the title is announced: the page already translated it, so navigation needs no strings of its own.
- **Busy:** `<html aria-busy="true">` while a navigation runs.
- **Progress bar:** `[data-whippet-progress]`, 3 px, fixed at the top, `aria-hidden`, after 150 ms (Livewire's
  value; Turbo waits 500 ms). Its colour is `var(--whippet-progress-color, #2563eb)`, so a site restyles it from its
  own stylesheet without `!important`.
