# 0530: App helpers, and the script that carries them

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Implements item 2 of [0016](0016-ui-kit-and-app-helpers.md) with
0531 to 0537.

## What was built

| Helper                       | How an author asks for it                                      | Record |
| ---------------------------- | -------------------------------------------------------------- | ------ |
| Optimistic updates           | `pending(toggle, todo.id)` in a template expression            | 0531   |
| Undo for destructive actions | `on:click.undo={remove(todo.id)}`, `data-undo="Task removed."` | 0532   |
| Load more, infinite scroll   | `button(data-load-more="#items" on:click={more()})`            | 0533   |
| Autosaved drafts             | `form(data-autosave="contact")`                                | 0534   |
| Polling                      | `refresh every 30s` in `@server` (**new syntax**)              | 0535   |
| Offline indicator and queue  | `on:submit.prevent.queue={add()}`, `p(data-offline hidden)`    | 0536   |

Only `refresh every` is new syntax. Everything else uses what conventions.md allows: modifiers of the `on:` family,
one more optional argument to the `pending()` built-in, and plain author-facing `data-` words.

## One script, only on pages that use a helper

The browser parts live in `src/client/helpers/` and are bundled into one script, served at
`<path>/helpers/<hash>.js` (`src/client/helpers/asset.ts`, the same pattern as the push script, 0424).

- `@whippetHead` links it only when the page's HTML uses a helper: `data-w-poll=`, `data-autosave=`,
  `data-load-more`, `data-offline`, or a handler list holding `"undo` or `"queue`. A false match (the words in
  escaped text) only loads the script. Other pages, live or not, get nothing, not even a tag.
- A plain form with `data-autosave` on a page without live components gets the script without the runtime.
- Once loaded, the script sets up the elements it finds, and looks again after every change to the DOM (one look
  per task, so a whole morph costs one) and after every page swap.
- `whippet build` writes `_whippet/helpers.js` whenever a template's source uses a helper (`sourceUsesHelpers`:
  the attributes, `.undo`, `.queue` or a `refresh every` line), whether or not the app has live components, so a
  built server never has to bundle it from sources it may not have.

**Not covered:** a helper that appears only after a morph, on a page whose first HTML used none, finds no script:
`.undo` then sends at once and `.queue` shows the usual offline message. Put the helper in the first render (hidden with
`show` if needed), as the guides say.

## The runtime's share: one event

The runtime knows nothing about Undo, queues, polling or drafts. It has one hook (`src/client/helpers-link.ts`):
before every action call, and after a call failed because the server could not be reached, it fires
`whippet:hold` on `document` with `{ offline, args, modifiers }`. The helpers script may set `wait` to a promise;
the runtime then waits for it and sends the call (`true`) or drops it (`false`). A call keeps counting as pending
while it is held. Without the script nobody sets `wait`, and the call goes on as before.

Everything else the runtime does for the helpers:

- `parseModifiers` skips `undo` and `queue`, so they are never read as key names;
- client components pass a handler's modifiers to the live component with the call;
- a counter per action with its arguments, behind `pending(action, ...args)` (0531);
- a `checked` set from browser code also sets the property (0531);
- a held call that failed offline is sent again with the values it was first sent with (0536).

Polling needs no hook at all: it reads its results from the root's snapshot attribute (0535).

**Size**, `browser runtime (gzip)` measured with `Bun.gzipSync` on the minified runtime, on the working tree with
the other agents' work in progress: **12 302 bytes** with these changes, 12 112 without them, so **190 bytes** for
the app helpers. The baseline is not raised. The helpers script is about 6.0 kB gzipped; it includes the toast
region it shares with `toasts: true` (0513).

## Words

The helpers' built-in words ("Undo", "You are offline…", "Back online.", "Your draft was restored.", "More loaded:")
follow the document's `lang` for the seven languages of 0517 and are English otherwise
(`src/client/helpers/labels.ts`). Each can be replaced per element: `data-undo-label`, `data-restored`,
`data-loaded`, or an author's own `[data-offline]` element.
