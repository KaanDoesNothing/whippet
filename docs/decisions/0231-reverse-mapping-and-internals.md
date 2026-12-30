# 0231: Reverse mapping, and how the server reaches the checker

**Status:** accepted, 2026-12-30. Builds on 0050 and 0053.

## Reverse mapping

Hover, definition and completion start at a cursor in the `.whip` file and ask TypeScript about the shadow, which
needs the reverse of `mapShadowRange`. It lives in a new module, `packages/whippet/src/check/lsp-map.ts`
(`mapSourceOffset`), rather than in `compiler/shadow`, because only the language server needs it.

A source offset can lie in several mappings: a prop name is copied into the props type and into the
destructuring, a component name into the call and into the braces of its props object, and every expression has
zero-length mappings for its wrapping parentheses. The rules:

1. A mapping that holds the offset beats one the offset only touches at its end (the cursor right after a name).
2. A one-to-one copy beats a stand-in whose length differs (the braces that map to a component name).
3. Otherwise the first in shadow order wins. For a prop of `@props` that is the member of `$$Props`, which is what
   hover and definition should describe.

Offsets in plain markup, text and section keywords map to nothing; features there come from Whippet itself.

## Reaching the checker

The diagnostics mapping (`check/diagnostics.ts`), project loading (`check/project.ts`), analysis and the reverse
mapping are not public exports of `whippet-lang`. The server imports them from the workspace source in one module,
`src/server/whippet.ts`. That is acceptable because the server is bundled: nothing resolves those paths at run
time, and a refactor inside `whippet-lang` shows up as a type error in that one file. If another tool needs them,
they become a public entry point (`whippet-lang/check`) then.
