# 0611: The runtime reads stores through `store-info.ts`

**Status:** accepted, 2026-12-31. Part of the runtime size work ([0610](0610-runtime-size-audit.md)).

`client/store.ts` is `whippet-lang/client`: `store()`, the built-in `colorMode` and `clock` stores (created at the
top level of the module), and re-exports of toasts, confirm, clipboard, shortcuts, color mode helpers and
transitions. The runtime only needs `storeInfo`, yet importing it from `store.ts` made the bundler keep the
top-level `describe(...)` calls and the toaster's shared state: 879 + 48 minified bytes, 180 bytes gzipped.

`storeInfo`, the `STORE` symbol and the `StoreInfo` and `StorePersistence` types move to `client/store-info.ts`.
`store.ts` imports the symbol and re-exports the rest, so the public API of `whippet-lang/client` is unchanged; the
runtime's `stores.ts` imports `store-info.ts` only.

Rejected: `/* @__PURE__ */` on the two `describe` calls. It would fix this case but not the next top-level
statement someone adds to a public module; a small module the runtime owns cannot regress that way.
