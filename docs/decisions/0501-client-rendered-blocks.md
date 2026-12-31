# 0501: `@if`, `@for` and `@match` on client values render in the browser

**Status:** accepted, 2026-12-30. Implements the last sentence of item 1 of
[0014](0014-static-spa-and-client-fetch.md); **changes** [0261](0261-client-compiler.md) and
[0263](0263-client-compile-errors.md) for components with `@client`.

## Rule

In a component with `@client`, control flow whose condition, list or subject reads client state, a store, a fetch
result or `pending()` is a **client block**. WHIP3015 still covers `@let`, `@html`, `@markdown`, props, spreads and
whole `class`/`style` values everywhere, and control flow inside `@component` and in components without `@client`.
A live component's `@if pending(save)` keeps its error, so the brief's rule stands where it was written.

## Compiling

`live/check-block.ts` walks the block once and rewrites each piece of code for the client scope with the same
`browserPiece` as any browser code: client values read `$$s`, server values from outside the block are captured on
the element that holds the block, and names the block declares (`@for` items, `@let`) stay plain variables. Handlers
in the block are functions of the module; the block's own values they read are captured per element while the
block renders, so each item's button knows its item.

The block is written twice from the same element plans: the **server copy** (code as written; `pending()` is
`false`), which the server renders first, and the **browser copy**, from which the server's own code generation
(`browserTemplate` in `codegen.ts`) writes a render function `($$s) => string` into the client module. Same writer,
same escaping and attribute rules, so the two can only differ in their values. No `eval`, no `new Function`.

- **Holder.** When the block is the only content of an element (`ul` with one `@for`), that element carries
  `data-w-block="<fn>"`; otherwise a `div data-w-wrap` wraps it (`display: contents`). Lists and tables should hold
  their block alone, since a `div` inside `ul` or `tbody` is not valid there.
- **Keys.** A keyed `@for` in a block writes `data-w-key` on its items in both copies (the live code generation skips
  items that already have one), so the first browser render matches the server's HTML.
- **WHIP3026** for components, `@html`, `@markdown`, `@children`, `@render` and `@component` in a block: they
  cannot render in the browser, and `@html` from browser code would be unchecked HTML.
- In a live component a client `@for` needs a key (WHIP3008), as everywhere there.

## Runtime

The root's single effect first renders each of its blocks (the render function's reads are tracked), compares the
HTML with the last render, and morphs the holder's children with the own morph
([0361](0361-own-dom-morph.md)), keeping an open dialog and running transition classes, and playing enter and
leave transitions through the animator's `morphing` hooks, as live updates do. Then the bindings of every element,
the new ones included, apply in the same run, and the root's listeners learn new event names.

The helpers the render functions call (`escape`, `attr`, `attrs`, `classAttr`, `json`, ...) are the server's
modules, re-exported by `src/client/template.ts`. `escape` uses Bun's escaper only where `Bun` exists and the
reference implementation otherwise, so the browser escapes exactly like the server.
