# 0613: The runtime's core contract

**Status:** accepted, 2026-12-31. Part of the runtime size work ([0610](0610-runtime-size-audit.md)); the chunks are
in [0612](0612-lazy-runtime-chunks.md).

The core is what every page with a live or client component loads, `<path>/runtime/<hash>.js`. It holds what is
needed on every such page, or what must run synchronously:

- **Live components** (`component.ts`, `protocol.ts`): the snapshot, the action queue (one request at a time per
  component), bindings recorded for the next action, `pending()`, the refresh hook the push script fires, the hold
  hook of the helpers script, redirects and reloads.
- **Morph** (`morph.ts`), with ranges (0593): live answers and client blocks both patch synchronously.
- **Signals** (`signals.ts`): state, stores and every binding effect.
- **Client components** (`client.ts`, `fields.ts`): roots, `register`, bindings (`show`, text, attributes, classes,
  styles, `bind:`), the hooks client modules plug into (`setup` for `fetch` lines, `blocks` for client blocks, the
  animator).
- **Handlers** (`handlers.ts`, `modifiers.ts`, `markup.ts`): attribute parsing, URL checks, modifiers, keys,
  `currentTarget`.
- **Stores** (`stores.ts`, `store-info.ts`): one instance per name, restored from and saved to storage.
- **Small hooks**: input counting (`preserve.ts`), `show` and modal open/close (`dialog.ts`), the animator slot
  (`animate/hooks.ts`), the navigation, push and helpers event names, and the chunk loader (`chunks.ts`).

Everything else is a chunk or a script of its own (navigation, push, helpers, toasts, shortcuts, the animator, the
`fetch` and block helpers in page bundles).

## Rules for new runtime code

1. Ask first whether every live or client page needs it, or whether it must run synchronously in a handler or a
   morph. If neither, it is a chunk: add a line to `chunks.ts` and, when a page's HTML shows it will use the chunk at
   once, a marker in `PRELOAD` (`client/asset.ts`).
2. A chunk receives core state as arguments; it never imports a module the core bundles (the build fails if it does).
3. A hook another script or page bundle plugs into (an event name, a slot like the animator's) belongs in the core
   when it is a few lines; the code behind it does not.
4. `bench:check` guards the core at 10% over its baseline and each chunk on its own. Raising the core's baseline
   needs a decision record that says why the code cannot be a chunk.
