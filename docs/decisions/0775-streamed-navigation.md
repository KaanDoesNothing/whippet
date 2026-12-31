# 0775: Smooth navigation reads streamed pages as they arrive

**Status:** accepted, 2026-12-31. Item 3 of [0021](0021-loop-wave-three.md). Closes the "smooth navigation waits"
gap of [0746](0746-streaming-measurements-tests-and-gaps.md). Refines [0315](0315-navigation-fetch-and-fallbacks.md)
and [0741](0741-streamed-pages.md); keeps [0311](0311-navigation-script-and-body-replace.md)'s body replace, the
strict CSP of [0363](0363-csp-in-every-browser-suite.md) and the script budget of
[0647](0647-navigation-script-chunks.md).

## The response

A navigation request gets **the same streamed response as a full load** (`mayStream` no longer refuses
`x-whippet-navigate`). No body-only or JSON format: one answer per URL keeps HTTP caching whole (0315's reason), and
the head is needed anyway for the merge. Two small additions tell navigation where it may start:

- **`<!--w:s-->` after the shell**, the last bytes of the first piece. Network pieces do not follow the server's
  pieces, so navigation cannot know that the shell is complete without a marker; the next bytes may be seconds
  away. A full load ignores the comment, like the block markers.
- **`x-whippet-stream: 1`** on streamed responses, so navigation reads only those piece by piece and every other page
  with `response.text()` as before. If a proxy drops the header, navigation reads the whole page and shows it once
  everything arrived: the behaviour before this record.

Pages without `@await`, prerendering, SPA builds, crawlers, `HEAD`, cached routes and `http.stream: false` are
unchanged: they are still sent whole, without the comment or the header.

## In the browser

1. `fetchPage` sees the header and loads the new `late` chunk, whose `readShell` reads until `<!--w:s-->`. The page
   so far is parsed and swapped in with the existing `show`: head merge, body replace, persisted elements, view
   transition, scroll, focus, announcement and `whippet:navigated`, as for any page. The progress bar and
   `aria-busy` end there, as the browser's own loading indicator would show the page.
2. The rest is read as it arrives. Each time the text holds complete chunks (up to the last `<!--w:c-->`), they are
   parsed with `DOMParser`, appended to the body as inert templates, and placed by `placeStreamed`, the function
   the stream script runs on a full load. So placement, nested blocks, `whippet:streamed` and the live runtime's
   connection of late components are the same code on both paths.
3. What follows the last chunk (the scripts and stylesheets late content needs, 0741's tail) is appended to the body,
   with scripts recreated so they run, as `swapBody` does.

## A newer navigation

Every step checks that its navigation still owns the page (`controller === owner`) right before it changes the DOM,
and the navigation's abort signal cancels the response (`reader.cancel()`, also for a prefetched response, which
was fetched without that signal). Block ids are numbers per page, so a chunk of page A would fit the markers of page
B: the check, not the ids, keeps it out. The e2e test navigates between two streamed pages with the same ids.

## Back and forward

While late content arrives the body carries `data-w-streaming`. A page left in that state is not kept in the
back/forward cache: its copy would show the `@pending` content for good. Going back fetches it again, streamed. A
page whose content all arrived is kept as before. The saved scroll position is applied when the shell shows, so it
may stop short until the rest arrives (gap).

## Errors

A failed deferred load shows `@catch`, or the default alert, as on a full load: the server writes it into the
chunk. A connection that breaks after the shell logs the error and loads the page fully (`location.reload()`; the
address bar already shows it), as a broken full load would need too. A chunk that cannot be fetched (offline) makes
the navigation a full load, as 0647's failures do.

## Size

Measured with `bun bench/run.ts --check` (Bun 1.5.0, gzip):

| File               | Before |  After |
| ------------------ | -----: | -----: |
| Navigation script  |  5,644 |  5,793 |
| Chunk `late` (new) |      — |  1,421 |
| Browser runtime    | 10,689 | 10,687 |

The script is 9.7% over its 5,279 baseline, inside the 10% budget, which leaves about 14 bytes. A first version
with the reader in the script was 5,980 (+13.3%): reading the shell moved into the chunk behind the header, the
chunk returns the late content with its own `place` function, and `show` takes the rest, so the script holds only
the header check, the cache guard and the call.

## Rejected

- **A navigation-only format** (JSON with the shell and chunks, or a body-only answer): two answers per URL, a
  `Vary` on a custom header, and a second renderer of the same stream.
- **Waiting for the whole stream before swapping** (0741's choice): the gap this record closes.
- **Morphing the shell into the page as content arrives**: navigation replaces the body (0311); morphing each chunk
  would need the runtime's morph in the navigation script, which has no budget for it.
- **The stream script on its own** (it is linked from the streamed page's head, which the merge adds): it runs
  once at insertion, when the document is no longer loading, so it would place only what had arrived by then, and
  it cannot tell a stale page's chunk from the current one.
