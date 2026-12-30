# 0020: Compiled output is TypeScript

**Status:** accepted, 2026-12-30

Expressions embedded in a `.whip` file are TypeScript (`as const`, `user!.id`, typed `@props` and
`@component` parameters). Something has to remove the types before the code runs.

**Options:**

1. Strip types in the compiler with a transpiler (`Bun.Transpiler`). This ties the compiler to Bun, and the
   compiler must stay pure so it can later run in the browser playground and in the ESLint parser.
2. Strip types ourselves from the oxc syntax tree. Possible, but a second type stripper is a lot of code to
   get exactly right, and `ts.ts` would take on a job it does not have.
3. Emit TypeScript and let the loader transpile it.

**Decision:** option 3. `compile()` returns an ES module written in TypeScript. The Bun plugin returns it with
`loader: "ts"` (decision 0031); `Bun.build` does the same. The generated module also declares the props type
(`type $Props = { ... }`) and passes it to `$w.component<$Props>()`, which is the starting point for typed
`render()` calls and `whippet check` in milestone 2.

**Consequences:** anything that runs compiled code without Bun must transpile TypeScript first. Bun's `ts` loader
drops imports that are only used as types, which is what `@import type` wants anyway. The playground (milestone 6)
will need a type stripper in the browser; that is a separate decision when it comes.
