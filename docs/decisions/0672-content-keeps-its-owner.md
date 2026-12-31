# 0672: Content passed to a component keeps its owner

**Status:** accepted, 2026-12-31. Closes the gap raised in [0521](0521-content-outside-browser-roots.md); needed by
[0671](0671-events-and-bindings-on-calls.md).

## The problem

An element's browser code runs in the nearest browser root around it (`[data-w-client]` or `[data-whippet]`). Content a
caller passes to a component (default content and slots) is rendered inside the component, so when the component is
a client component, the caller's handlers, bindings and `show` in that content were looked up in the wrong module.
The UI kit worked around it by never putting a root around content (0521); shadcn/ui's Dialog with a bindable `open`
needs one.

## Decision

- The render counts browser roots. `RenderContext.depth` is the number of roots around a component; a compiled render
  sets `$$d` to that plus one when the component is a client root (live components count one for their own root),
  and passes `depth` to every call.
- Content closures receive the depth of the place they are rendered (`$w.children($ctx, $$p)`,
  `$w.slot($ctx, name, $$p)`). An element of the content with runtime attributes gets `data-w-up` = that depth minus
  its author's: the number of roots to skip. The runtime's `ownerRoot` honours it, so handlers, bindings, `show`,
  text, attributes, captures and client blocks of the content all run in the author's root.
- Forwarded handlers (0671) carry the same count per entry as `up`, because one element can hold both its own handlers
  and its caller's.
- Without depth (code compiled before this change, or a component rendered by hand), everything is at depth 0 and
  nothing is skipped: the old behaviour.

## Cost

About 0.4 KB gzipped of runtime with 0671 (`browser runtime (gzip)` 10,491 bytes with the rest of this branch, against the 10,412 baseline and its 10% budget), and two `const`
lines per compiled render.
