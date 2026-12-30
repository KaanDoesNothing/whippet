# 0003: Shape of a compiled component

**Status:** accepted, 2026-12-30

A `.whip` file compiles to an ES module:

```js
import * as $w from "whippet-lang/runtime";
// user @import statements, unchanged
export default $w.component({
  name: "Login",            // from the file name
  id: "examples/admin/views/Login", // project-relative path without extension, given by the loader
  async render(props, $ctx) { /* returns an HTML string */ },
});
```

- `whippet-lang/runtime` is an internal entry used only by generated code. It holds the escapers and
  attribute helpers. It is not documented as public API.
- `render` is async from the start. Live components will need awaited loads, and nested component calls
  must not change shape between milestones.
- `$ctx` carries the default content (`children`), named slots, and per-request data the plugin provides.
  The compiler adds a TypeScript declaration (`Component<Props>`) so `render` in Elysia type-checks props.
- Props defaults are applied inside `render`. Unknown props are not an error at runtime; `whippet check`
  reports them at compile time in milestone 2.
