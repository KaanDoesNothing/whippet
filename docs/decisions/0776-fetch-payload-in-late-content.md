# 0776: `fetch` results of late content travel with their chunk

**Status:** accepted, 2026-12-31. Item 3 of [0021](0021-loop-wave-three.md). Closes the "`fetch` lines inside late
content are not pre-filled" gap of [0746](0746-streaming-measurements-tests-and-gaps.md). Extends
[0503](0503-server-fetch-and-payload.md)'s payload to streamed pages ([0741](0741-streamed-pages.md)).

## The problem

`fetch` lines run on the server while a page renders and their results go into one JSON payload, written at the end
of the body (0503). On a streamed page that tag is written with the shell. A client component inside an `@await`
block renders later: its `fetch` ran on the server and the HTML showed the data, but the result was not in the
payload, so the browser fetched it again and the component flashed `pending`.

## What changed

- The page's fetch scope remembers which payload keys were written. `payloadTag()` marks all of them, and
  `latePayload()` returns the entries added since, as escaped JSON, and marks those.
- `awaitBlock` registers its content with `latePayload`, which the stream collector calls once the content is
  ready, in the request's scope. The chunk carries the entries as an attribute,
  `<template data-w-chunk="1" data-w-data="…">`, escaped like any attribute; the JSON itself escapes `<`, `>` and `&`
  as the payload tag does. A chunk without new entries has no attribute.
- `placeStreamed` merges the entries into `#whippet-data` (creating it when the shell had none) **before** it
  inserts the content. The runtime reads the payload fresh when a client component starts (0503), and it starts the
  late component on `whippet:streamed`, so the component finds its data. The merge writes `<` back as `<`.
- The runtime now also connects client components on `whippet:streamed` (`connectAll`), not only live ones. Before,
  a late client component whose module the shell had already registered never started, since no new bundle
  arrived to register it.
- A page without `@whippetHead`, whose blocks are filled in on the server, now writes its payload tag after the
  blocks, so it holds the late entries too.

Both paths use it: a full load through the stream script, smooth navigation through the same `placeStreamed` in
its `late` chunk ([0775](0775-streamed-navigation.md)). The runtime grew by nothing measurable (10,689 to 10,687
bytes gzipped).

## Rejected

- **A second payload script per chunk** (`<script type="application/json" data-w-payload>` inside the template):
  the runtime would have to read several elements, and the script would sit inside the author's layout, in a list
  or a table row.
- **Holding the payload tag until the end of the stream**: the shell's own client components would then start
  without their data, which is the flash this avoids.
