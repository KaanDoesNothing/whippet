# 0351: The markup transitions compile to

**Status:** accepted, 2026-12-30. Part of [0012](0012-animations.md); extends the table of
[0270](0270-client-runtime-scope-and-markup.md).

| Attribute                 | Value                                                                             |
| ------------------------- | --------------------------------------------------------------------------------- |
| `data-w-transition`       | `transition:` — a JSON array, below                                               |
| `data-w-in`, `data-w-out` | `in:`, `out:` — the same array; the runtime reads them before `data-w-transition` |
| `data-w-flip`             | `animate:flip` — `{}`, JSON options, or a function index                          |
| `data-w-leaving`          | set by the runtime on an element a live update removed, while it leaves (0353)    |

The array is `["fade"]`, `["fly", {"y":16}]` (options the server computed), `["fly", 3]` (function 3 of the client
module computes them, for options that read client state), `["css", "toast"]` or `["use", {...}]` (the
`defineTransition` JSON). Server-side options go through `$w.json` like `data-w-on`, so they are escaped as any
attribute. A function index follows the rules of every other binding: it belongs to the module of the element's
nearest root, and captured server values in it use `data-w-cap`.

A component whose only browser part is a transition gets a client module (with the animator, decision 0352) but no
client root: nothing about its markup needs one. Options with client values add functions, so such a component
gets a root as with any browser code. The server output of a page is otherwise unchanged; pages without browser
code still ship no JavaScript.
