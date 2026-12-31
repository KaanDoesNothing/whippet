# 0473: Templates reload the page

**Status:** accepted, 2026-12-30. Item 7 of [0013](0013-nuxt-parity-scope.md) (Vite support).

## Decision

Templates render on the server, so a changed template has nothing to patch in the browser. The plugin's `hotUpdate`
handles `.whip` and `.md` files and stylesheets imported from templates:

- in every environment it invalidates the file's modules, and the generated module of a stylesheet;
- in the server environment it returns them, so the module runner drops them and the next request renders the new
  file;
- in the client environment it sends `full-reload` and returns `[]`.

Client modules are not hot-swapped: the page's client and live state would have to move to the new module, which
the runtime cannot do today. `reload: false` leaves the reload to the server, which `whippet dev` needs
([0477](0477-vite-in-whippet-dev.md)). Everything else, such as the app's own CSS and modules, updates as Vite does.
