# 0803: Streamed pages preload the `late` chunk; a prefetch loads it

**Status:** accepted, 2026-12-31. Item 2 of [0022](0022-loop-wave-four.md). Closes the "`late` chunk is not
preloaded" gap of [0777](0777-streamed-navigation-tests-and-gaps.md). Uses [0647](0647-navigation-script-chunks.md)'s
markers.

## Measured

The first navigation to a streamed page fetches the `late` chunk after the response headers, before it can read
the shell. In Chromium with emulated latency, a click with no prefetch (`link.click()`), from a page that has not
loaded the chunk and from one that has, to `examples/navigation`'s `/report` (five runs each, milliseconds to the
shell on screen):

| Latency | Chunk not loaded        | Chunk loaded            |
| ------: | ----------------------- | ----------------------- |
|    0 ms | 46, 22, 37, 24, 36      | 27, 19, 35, 27, 28      |
|   50 ms | 196, 153, 140, 149, 155 | 135, 100, 93, 102, 87   |
|  100 ms | 274, 249, 271, 260, 257 | 148, 142, 142, 159, 154 |

One round trip, as expected: worth removing, at the price of one immutable file (1,799 bytes gzipped).

## The choice

- **A prefetch already loads it.** `fetchPage` loads the chunk as soon as a prefetched response says it streams,
  so with the default `prefetch: "hover"` the chunk arrives while the pointer rests on the link, or between the
  press and the click. The e2e test checks that the click itself then requests no chunk. This costs nothing: only
  a link that leads to a streamed page loads it.
- **A streamed page preloads it** with `<link rel="modulepreload">`: `@whippetHead` sees the page's block markers
  (`<!--w:d:`, which escaped text cannot hold) the way it sees ` data-transition-name="`. A site whose pages stream
  tends to link streamed pages, such as the same page with another query. It also covers
  `prefetch: false` and clicks too quick for a prefetch, from such pages. The `Link` header of 0742 announces it
  too, so a CDN with early hints sends it before the page.

## Rejected

- **Preloading it on every page when the navigation script starts**: every page of every site with navigation
  would fetch 1.8 kB that most never run; most sites have no `@await`.
- **Fetching it in parallel with every navigation request**: the same cost on every click of sites that do not
  stream, and the header tells navigation it is needed only one round trip later anyway.
- **Marking links to streamed pages on the server**: the server knows a page streams only when it renders it.
