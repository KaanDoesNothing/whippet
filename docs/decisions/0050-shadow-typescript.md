# 0050: Shadow TypeScript

**Status:** accepted, 2026-12-30

`whippet check` and the ESLint parser need TypeScript to see every embedded expression in the scope it has at
runtime. `compiler/shadow.ts` turns a parsed file into a TypeScript module (the shadow) plus a table of mapped
ranges back to the `.whip` source. It is pure, like the rest of the compiler.

## Shape

- `@import` lines are copied, then a prelude of declared helpers whose names start with `$$` (user code never
  starts names with `$$`, so they cannot clash).
- `type $$Props` comes from `@props`; the default export is `declare const $$default: Component<$$Props>`, so
  importers of the shadow get exact props.
- Local components are module-level constants, as in the compiled module:
  `$$local(async ({ a, b = d }: { ... }) => { ... })`. Their bodies do not see the file's props or `@let`, exactly
  like codegen. A parameter with a default and no type gets the type of its default.
- `export async function $$render($$input: $$Props)` holds the rest: props destructured with their defaults
  (annotated, so each default is checked against its prop type), the `@server` and `@client` declarations, then the
  markup as statements in the scopes the compiled module uses: `@let` is a `const`, `@if` an `if`, `@for` a
  `for...of` with `const index: number`, `@match` a `switch`, and element content shares the enclosing scope.
  Content passed to a component and each `@slot` is a nested block (the compiled module uses a closure).
- A component call is `$$props(Name, { key: value, ... })` with
  `declare function $$props<P>(c: Component<P>, props: NoInfer<P>)`, so an unknown prop is an excess-property
  error at its key and a missing prop is an error at the object literal. Quoted literals stay literal, so
  `status="paid"` matches a union. Bare attributes are `true`; interpolated text is a string.
- `@match` without `@default` ends with `default: $$never(subject)`; what TypeScript finds left over is reported as
  WHIP3002 (decision 0054). A computed subject is stored in a temporary first; a plain reference such as
  `order.status` is switched on directly, so cases narrow it.

## Mapping

Embedded code is copied from the source text as written (`source.slice(code.span)`), not from the dedented
`Code.code`. Leading spaces on continuation lines mean nothing to TypeScript outside strings, and the parser never
dedents inside strings or template literals, so the copy is the same program and maps character for character.

Each mapping is `{ shadowStart, shadowEnd, sourceStart, sourceEnd, role }`. When both lengths are equal the range
maps linearly; otherwise a start maps to `sourceStart` and an end to `sourceEnd`. That is how the braces of a props
object map onto the component name, and how the parentheses around an expression map to its edges.

`role` says when an error deserves Whippet wording: `props` (keys and braces of a component call), `match` (the
exhaustiveness check), or `code`.

## Consequences

- Shadows are generated text, never written to disk by `whippet check`.
- `@server` and `@client` are typed with the meaning that is already settled (decision 0052); where code runs is not
  modeled until milestones 3 and 4.
- The ESLint parser consumes `shadow()` and `mapShadowRange()` from `whippet-lang/compiler`.
