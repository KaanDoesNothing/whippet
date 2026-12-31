# 0610: Runtime size audit, before the lazy chunks

**Status:** accepted, 2026-12-31. Follows [0365](0365-runtime-size-after-signals.md) and
[0343](0343-benchmark-sizes-stay-exact.md).

After milestone 9 set the baseline to 10,412 bytes (0365), features kept landing in the one runtime file: navigation
and push hooks, uploads (0456), animation hooks (0352), color mode (0465), the `clock` store (0512), helper events
(0530), `fetch` and block hooks (0503 to 0509), `currentTarget` (0592) and range morphs (0593). `browser runtime
(gzip)` reached **12,417 bytes**, 19% over the baseline and over the 10% budget `bench:check` allows (11,453 bytes).
The baseline is not raised; the runtime is brought back under it (0611 to 0614).

## How it was measured

`Bun.build` with `metafile: true` and the runtime's own options (`target: "browser"`, `format: "esm"`,
`minify: true`); `metafile.outputs[…].inputs[…].bytesInOutput` gives each source file's minified bytes in the
bundle. Gzip is not additive per file, so the table gives minified bytes; the totals are the gzipped bundle.

| Module                                         | Minified bytes | Needed on every live or client page?                   |
| ---------------------------------------------- | -------------: | ------------------------------------------------------ |
| `signals.ts`                                   |          3,926 | yes: state, stores, `pending()`                        |
| `client.ts`                                    |          3,777 | yes: client roots and bindings                         |
| `component.ts`                                 |          3,727 | yes: snapshot, action queue                            |
| `preserve.ts`                                  |          3,620 | only once a live answer arrives (focus, scroll, typed) |
| `handlers.ts`                                  |          2,382 | yes                                                    |
| `morph.ts` (with ranges, 0593)                 |          2,064 | yes; client blocks morph synchronously                 |
| `dialog.ts`                                    |          1,835 | only on pages with a modal                             |
| `markup.ts`                                    |          1,829 | yes: attribute parsing and URL checks                  |
| `modifiers.ts`                                 |          1,702 | yes: handlers decide `preventDefault` synchronously    |
| `notice.ts`                                    |          1,368 | only when an action fails                              |
| `color-mode.ts`                                |          1,233 | only with the `colorMode` store                        |
| `protocol.ts`                                  |          1,185 | yes                                                    |
| `server/url.ts`                                |            998 | yes: URL attribute checks (security)                   |
| `store.ts` (whole module, by its side effects) |            879 | no: only `storeInfo` was used                          |
| `upload.ts`                                    |            849 | only with a bound file input                           |
| `stores.ts`                                    |            666 | yes; persistence restores before the first bindings    |
| `color-mode-store.ts`                          |            505 | only with the `colorMode` store                        |
| `index.ts`                                     |            483 | yes                                                    |
| `fields.ts`                                    |            407 | yes                                                    |
| `ui/dom.ts`                                    |            401 | only `isTyping` (271 bytes) is needed                  |
| `animate/hooks.ts`                             |            254 | yes: the hook the page's animator plugs into           |
| `clock-store.ts`                               |            203 | only with the `clock` store                            |
| `server/escape.ts`                             |             97 | yes                                                    |
| `toast/toaster.ts`                             |             48 | no: pulled in through `store.ts`                       |
| navigation, push and helper event names        |             74 | yes: three event names                                 |
| **Bundle**                                     |     **34,536** | **12,417 gzipped**                                     |

Two findings:

- `store.ts` declares the built-in `colorMode` and `clock` stores at its top level and re-exports the toasts,
  confirm and shortcut helpers. The runtime imported it for `storeInfo` alone, and the bundler kept the top-level
  calls and the toaster's shared state. Fixed by 0611.
- About 11 kB of minified code (`preserve.ts`, most of `dialog.ts`, `notice.ts`, `upload.ts`, the color mode and
  clock stores) runs only on some pages, or only after a server answer. It moves into lazy chunks (0612), leaving
  the core described in 0613.

The size after the change is in [0614](0614-runtime-size-after-lazy-chunks.md).
