# 0851: Slot names are checked across files (WHIP3003)

**Status:** accepted, 2027-01-01. Closes the second half of item 2 of [0024](0024-loop-wave-six.md) and the
WHIP3003 gap of the docs audit ([0835](0835-docs-audit.md)). No new syntax, no new dependency.

## The problem

WHIP3003 had a code, a message ("Unknown slot") and a docs page that said "No check reports this code yet: slot
names are not compared across files". A call that fills `@slot footr` of a component that prints `@render footer`
compiled, type-checked and rendered nothing for that content, silently.

The page's summary, "@render or @slot names a slot that does not exist", reads as if both sides were checked. Only
the caller's side can be: `@render name` is what declares a slot, and the brief has no required slots ("A slot that
was not given renders nothing", in the components guide). So WHIP3003 is reported at a call's `@slot` whose name the
component never prints; a `@render` no caller fills is fine. The summary now says so. Required slots would be new
syntax and are not proposed here.

## Decision

The check rides on the shadow types (0050), like the parts check WHIP5007 (0690), so it works wherever a component
is typed: imported `.whip` files, package components (`whippet-lang/ui`), auto-imports and the editor.

- A component's type carries the slot names it prints, as a property that exists only in types:
  `$$Component<Props> & { readonly $$slots?: (name: "footer" | "actions") => void }` (`(name: never) => void` when it
  prints none). The shadow's default export and the `.d.whip.ts` declaration both have it (`slotsType` in
  `compiler/shadow/declaration.ts`); local components get it from `$$local(render, ["footer"])`.
- The names are every `@render` in the component's markup (`renderedSlots` in `compiler/props.ts`), through elements,
  calls (a `@render` inside content passed to another component forwards a slot), `@if`, `@for`, `@await` and
  `@match`, but not inside its local components, which have their own.
- Each `@slot` of a call becomes `$$slot(Card, "footr")` in the caller's shadow, the string mapped to the slot's
  name with the role `slot`. Its parameter is the callee's slot names; a type without `$$slots` (a component written
  in TypeScript) takes any string.
- A call written directly in the content of a compound component may be collected as a part, and the parent reads
  `part.slots` itself (0690), so it passes its parent: `$$slot(Item, "icon", Menu)` takes any name when `Item` is one
  of `Menu`'s parts. The same component called anywhere else is checked.
- `mapShadowDiagnostic` turns the type error into WHIP3003 at the slot's name, an error: "Card has no slot named
  "footr". It renders "footer", "actions"." with the closest name as the suggestion (`closest`, as the parser's
  directive suggestions), or how to add the slot when none is close or the component prints none.

The property name starts with `$$`, which the shadows keep for generated names, and it is optional, so TypeScript
importers of a `.whip` component see no difference (`render(Card, props)` is unchanged).

### Rejected

- **A cross-file pass in `whippet check` that reads the imported files' syntax trees.** It would have to resolve
  imports, packages and auto-imports itself, and the editor would not get it; the TypeScript program already does
  all of that.
- **Reporting `@render` names no caller fills.** Optional slots are the brief's design; a component library's slot
  would be an error in every app that does not use it.

## Tests

- `packages/whippet/test/check/slots.test.ts`: `renderedSlots` through markup but not local components; the
  declaration lists the names, or `never`; `whippet check` reports WHIP3003 at the name with its line and column for a
  misspelled slot (suggestion `Did you mean "footer"?`), a slot no name is close to, a forwarded slot (`Panel` prints
  `extra`, not `footer`) and a component that prints none; local components; a part inside its compound parent takes
  any slot while the same component outside it is checked; a component declared in TypeScript takes any name.
- `packages/vscode-whippet/test/server.test.ts`: the language server reports WHIP3003 at the slot name with the
  suggestion.
- The docs build type-checks `errors/WHIP3003.whip` (now importing `reference/Card.whip`) and requires WHIP3003, and
  `WHIP3003.fixed.whip` to be clean.
- Declaration tests in `test/check/acceptance.test.ts` and `test/check/mapping.test.ts` include the new property.

`whippet check` on every example in `bun run typecheck`, `examples/spa`, `examples/vite-app`, `examples/dropin`,
`apps/playground`, `apps/docs` and `packages/whippet/src/ui` reports no WHIP3003: no example fills a slot its
component does not print.

## Gaps

- The ESLint plugin does not report type diagnostics, so it does not report WHIP3003 either; `whippet check` and the
  editor do.
- TypeScript shortens long unions in its messages, so for a component with many slots the list in the message may end
  with "... N more ...".
