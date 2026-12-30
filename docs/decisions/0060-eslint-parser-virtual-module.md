# 0060: The ESLint parser builds its own virtual module

**Status:** accepted, 2026-12-30

## Decision

`eslint-plugin-whippet` parses a `.whip` file in four steps:

1. `parse` from `whippet-lang/compiler` checks the file. Its first error becomes ESLint's fatal parse error, with
   the `WHIPnnnn` code in the message and the exact line and column.
2. `src/parser/virtual.ts` writes the embedded TypeScript into a **lint-shaped virtual module** with a mapping
   table back to the source. Props, state, loads and actions are module-level bindings, `@let` is a `const`,
   `@for` a `for...of`, `@if` an `if`, `@match` a `switch`, an element's children a block, a handler an arrow
   function with a `$event` parameter, an action a `function` whose `function` keyword and parentheses map to
   `action` and its real parentheses.
3. `@typescript-eslint/parser` parses that module and analyses scopes. Every node, token and comment gets its
   `.whip` range back; generated scaffolding (wrapping parentheses, `const` keywords) has none and is dropped.
4. Builder closures recorded while writing the module pick the real nodes out by their virtual offsets and wrap
   them in `Whip*` template nodes (`WhipElement`, `WhipAttribute`, `WhipFor`, `WhipRawHtml`, `WhipState`, ...).
   Their visitor keys are merged into the TypeScript ones, so rules visit template and code nodes alike.

Scope details:

- The scopes of generated blocks are attached to the template nodes that replace them (through the scope
  manager's `nodeToScope`), so `getScope()` on a `WhipFor`, `WhipEventHandler` or `WhipLocalComponent` finds
  the loop, handler or component scope.
- `ctx`, `t`, `fail`, `dispatch`, `redirect`, `errors` and `pending` are added with `scopeManager.addGlobals`
  (the method ESLint 10 requires of scope managers). They resolve for `no-undef`, and a user's own declaration
  shadows them as it would in the compiled module.
- Props, state, loads, actions, the implicit names and `$event` are marked `eslintUsed`: the compiler proves
  they are needed (props are the public interface; whether state, loads and actions are used is
  `whippet/no-unused-state`'s judgment). Imports, `@let`, loop variables and component parameters are not
  marked, so `no-unused-vars` reports them when they are really unused. References from markup count, so state
  and imports used only in markup are never reported.
- Whippet's own `//` comment lines become ESLint `Line` comments, so `// eslint-disable-next-line` works in
  markup and rules can read explanations.

## Why not the shadow TypeScript of decision 0050

The milestone plan intended the ESLint parser to consume `compiler/shadow.ts`. It landed while this package was
being built, and it shares the idea (scaffold plus a mapping table), but it is shaped for the type checker, not
for rules:

- Everything sits inside `async function $$render(...)`, and every action is `async`, so `require-await` and
  code path rules would see functions the user never wrote.
- `const { ctx, t, fail, ... } = $$server()` declares the implicit names as locals: unused ones would need
  filtering, and a user's `@import { redirect }` would become a redeclaration.
- Component calls become `$$props(Card, { ... })`, state `$$state<...>(init)`, schemas `$$schemaN` temporaries,
  and `@match` adds `$$never` checks. Every such construct would need its own filter in the ESLint parser.
- Its output changes as type checking improves (exact props, exhaustiveness), which would silently move nodes
  out from under the rules.

The lint module needs none of that: no types for `ctx` or `t`, no props checking, and the two stay
independent. Type-aware checks belong to `whippet check` (brief, "ESLint support"), so nothing is lost.

If both modules grow alike later, the shared part is the emitter and mapping table; merging them is a refactor,
not a design change.

## Limits

- No type information: typed rules (`strictTypeChecked`) cannot run on `.whip` files. `parserServices` has the
  TypeScript parser's services without a program, plus `whippet.file`, the Whippet syntax tree.
- Template text has no tokens. Rules that look for tokens around a template node find the nearest code token.
- Handler and markup statements are analysed as module-level code paths (their wrapper functions are dropped);
  actions keep a real `FunctionDeclaration`.
- `//` comments inside an attribute list that do not start a line are not exposed as comments.
