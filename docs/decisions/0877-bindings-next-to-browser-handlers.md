# 0877: A binding next to a browser handler is accepted by the endpoint

**Status:** accepted, 2027-01-01. Found by the tracker dogfood app ([0025](0025-dogfooding.md) item 1, findings in
[0870](0870-dogfooding-findings.md)). A bug fix of the bound-paths list of [0320](0320-bindings-only-bound-paths.md). No syntax change,
no new dependency.

## Problem

The tracker's issue search is a live component's input that is bound, searches as you type, and takes focus on `/`:

```whip
input#issue-search(bind:value={q} on:input.debounce.250ms={search()} on:keydown.window.slash.prevent={document.getElementById("issue-search")?.focus()})
```

Typing answered `400 {"error":"Binding \"q\" is not bound in the template."}` and the list never changed.

The definition lists the paths the template binds, and the endpoint accepts bindings for those only (0320). The list was
computed from the file after the browser plan ([0261](0261-client-compiler.md)) had rewritten elements that carry browser code: their
`bind:` attributes become `data-w-bind` attributes, so the list no longer saw them. Any bound element of a live
component with a handler that runs in the browser, rather than calling an action, lost its binding on the server.

## Decision

The list comes from the file as written, the same `boundPaths(source)` the rest of the code generation already used,
passed to the live definition as `bound`. The endpoint's rule is unchanged: a path is accepted only when the template
binds it.
