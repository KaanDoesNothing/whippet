# 0614: Runtime size after the lazy chunks, and the bundler options

**Status:** accepted, 2026-12-31. Part of the runtime size work ([0610](0610-runtime-size-audit.md)).

## Sizes

`bench/run.ts`, gzipped as servers send them. The `browser runtime (gzip)` baseline stays **10,412** bytes (0365);
it was not raised.

| File                                                          |   Minified |    Gzipped |
| ------------------------------------------------------------- | ---------: | ---------: |
| Runtime before this work (0610)                               |     34,536 |     12,417 |
| After `store-info.ts` (0611)                                  |     33,915 |     12,237 |
| After the dialog, notice, upload, color mode and clock chunks |     29,730 |     10,892 |
| **Core after the `view` chunk too (0612, 0613)**              | **26,565** | **10,004** |
| Chunk `dialog`                                                |      1,205 |        660 |
| Chunk `view`                                                  |      3,434 |      1,272 |
| Chunk `notice`                                                |      1,401 |        772 |
| Chunk `upload`                                                |        923 |        569 |
| Chunk `colorMode`                                             |      1,750 |        713 |
| Chunk `clock`                                                 |        226 |        188 |

The core is 3.9% under the baseline (it was 19.3% over), and has room for the live-query hook and other small hooks
before the 10% budget (11,453 bytes). A live page that sends actions also fetches `view` and `notice` after `load`
(2,044 bytes gzipped, cached for a year); pages fetch the other chunks only when they use them.

Core, minified bytes per module after the change:

| Module             | Bytes | Module                      | Bytes |
| ------------------ | ----: | --------------------------- | ----: |
| `component.ts`     | 4,040 | `server/url.ts`             |   995 |
| `signals.ts`       | 3,926 | `stores.ts`                 |   730 |
| `client.ts`        | 3,773 | `index.ts`                  |   669 |
| `handlers.ts`      | 2,384 | `store-info.ts`             |   436 |
| `morph.ts`         | 2,064 | `chunks.ts`                 |   410 |
| `markup.ts`        | 1,828 | `fields.ts`                 |   406 |
| `modifiers.ts`     | 1,703 | `ui/dom.ts` (`isTyping`)    |   271 |
| `protocol.ts`      | 1,184 | `animate/hooks.ts`          |   254 |
| `dialog.ts`        | 1,068 | `preserve.ts` (input count) |   188 |
| `server/escape.ts` |    97 | event names (3 modules)     |    74 |

The new chunks get entries of their own in `bench/baseline.json` (`runtime chunk <name> (gzip)`), so `bench:check`
guards each at 10% too.

## Bundler options

Checked against the `BuildConfig` documentation of `bun-types` 1.5.0 and measured on the core:

- `minify: true` turns on whitespace, identifier and syntax minification. Bun 1.5 adds `minify.restructure`
  (rewrites branches, loops and calls, inlines constants across files), which `true` leaves off: it saves 53 bytes
  gzipped on the core (9,924 to 9,871 without the loader rewrite). Not worth a transform that changes the shape of
  the code users debug, so it stays off.
- `target: "browser"` and `format: "esm"` stay: the runtime is a module script, and dynamic `import()` needs ESM.
- No dev-only code exists in the runtime to drop with `define`: its only `console` calls report failures to
  developers in production too, and its error messages are short already.
- `splitting: true` was tried and rejected (0612): it adds a module preload helper to the entry and can add a
  statically imported shared chunk.
- Repeated strings (attribute names, `[whippet]` prefixes) compress well under gzip; spelling them as constants
  would save almost nothing gzipped and make the code harder to read.
