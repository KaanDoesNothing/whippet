# 0505: Fetch and block helpers travel in the page bundle

**Status:** accepted, 2026-12-30. Keeps the size rule of [0273](0273-runtime-size-and-signals-note.md) and
[0365](0365-runtime-size-after-signals.md), as [0352](0352-animations-load-with-the-page-bundle.md) does for animations.

A client module with a client block imports `* as $w from "whippet:template"` (`src/client/template.ts`), and one
with fetch lines imports `{ fetches } from "whippet:fetch"` (`src/client/fetch.ts`). `bundleClient` and both Vite
resolvers map these to the files, so only pages that use them download them, once per page bundle.

The block renderer itself (`renderBlocks`: find the root's blocks, run their functions, morph the result with the
transition hooks) is in `whippet:template` too; the compiled module exports it as `blocks`, and the runtime only
calls `module.blocks?.(host)` with its own `morph` and `animator`, so the page has one copy of each. Fetch lines
reach the runtime through `setup` (decision 0504). Both bench size lines are new: `fetch helpers (gzip)` and
`client block helpers (gzip)`.

Measured on 2026-12-30 (Bun 1.5.0, minified, gzip):

| Script                                                          | Size        |
| --------------------------------------------------------------- | ----------- |
| `whippet:fetch` (`fetch helpers (gzip)`)                        | 1,425 bytes |
| `whippet:template` with `renderBlocks` (`client block helpers`) | 3,228 bytes |
| core runtime growth from this work, block code in the runtime   | +92 bytes   |
| core runtime growth from this work, block code moved out        | +63 bytes   |
| navigation growth from this work (SPA shells)                   | +394 bytes  |

The growth was measured on the working tree with only these additions stubbed out. What stays in the core runtime is
the two calls (`setup`, `blocks`) and the `RootApi` object: 63 bytes, 0.6% of the 10,412-byte baseline. The
navigation script grows by 7.2% of HEAD's 5,497 bytes.

## Raised

The working tree as a whole is past the budget because of work landing in parallel: `browser runtime (gzip)` is
12,416 bytes against the 10,412 baseline (+19.2%), and `navigation script (gzip)` 6,415 against 5,279 (+21.5%).
This work's share is the one above; the rest comes from other changes in the tree. The baseline is not changed.
