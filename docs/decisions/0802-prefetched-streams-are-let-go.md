# 0802: An unclicked prefetch of a streamed page is let go after 3 seconds

**Status:** accepted, 2026-12-31. Item 2 of [0022](0022-loop-wave-four.md). Closes the prefetch gap of
[0777](0777-streamed-navigation-tests-and-gaps.md). Refines [0314](0314-navigation-prefetch-and-history.md)'s
prefetch cache for [0775](0775-streamed-navigation.md)'s streamed responses.

## The problem

A prefetch reads a streamed page up to its shell and keeps the rest of the response open, so a click shows the
shell at once and the late content as it arrives. Unclicked, it stayed open for the prefetch cache's 30 seconds.
Each one holds a connection (six per host over HTTP/1.1, so `prefetch: "viewport"` on a list of streamed pages
could stall the site) and a server stream.

## What changed

- **In the browser.** A prefetch has an `AbortController` of its own. When its response turns out to be streamed,
  a timer starts as the shell arrives: unless the latest click took the entry, 3 seconds later it is dropped from
  the prefetch cache (if the cache has not dropped it already as its oldest) and the request is aborted, which also
  cancels the body. A later click fetches the page again, streamed, and shows its shell as soon as it comes. A
  click within the 3 seconds takes the entry and reads the rest, with what arrived meanwhile buffered by the
  browser; a newer navigation cancels it as before. Whole pages keep their 30 seconds.
- **On the server.** Bun cancels the response's stream when the client goes away (and aborts `request.signal`; the
  example's test server records it). `streamBody`'s `cancel` now also sets a flag, so a chunk that finishes
  rendering afterwards is not written and the tail is never rendered: nothing more is written for a client that
  left. The compression wrapper already passes the cancel on.
- **Deferred loads keep running.** A load is a promise the page started; it cannot be stopped from outside, and
  stopping it halfway could leave its work (a write, a cache fill) half done. It runs to its end and its result is
  dropped, as for a visitor who closes the tab. The guide tells authors to give slow calls a timeout of their own.

## Why 3 seconds

Most clicks follow a hover within a second; a prefetch exists to win the time between them. Past 3 seconds the
visitor is reading, not clicking, and a fresh request still shows the shell in one round trip. Shorter windows
would throw away prefetches of slow readers' clicks; longer ones keep connections busy for nothing.

## Rejected

- **Cancelling as soon as the shell arrives and keeping only the shell**: the late content of another request
  would not fit it. Block ids match, but the content, the payload and live component tokens of two renders need
  not, so splicing them is unsafe.
- **Reading the rest into a buffer while unclicked**: it holds the connection just the same.
- **Aborting deferred loads through a signal** (_changed by [0825](0825-request-cancellation.md): loads take `ctx.signal`
  where they choose to_): no load takes one, and half-finished side effects are worse than
  wasted work.
