# 0234: Hover, go to definition and completion

**Status:** accepted, 2026-12-30

## Hover and definition

Both map the cursor into the shadow (decision 0231) and ask TypeScript. Hover shows TypeScript's quick info with
the shadow's prefixes removed (`$$Props` reads `Props`). Definition maps each target back:

- a target inside a shadow maps through that shadow's mappings, so a prop in `StatTile(label=...)` goes to `label`
  in `StatTile.whip`'s `@props`, and a loop variable to its `@for`;
- a target in generated scaffold of another template (the declared default export a component import resolves to,
  or the import specifier itself) goes to the start of that template;
- targets in `.ts` files and declaration files are used as they are.

## Completion

The context comes from the line text and the syntax tree, which the parser builds even for a half-typed file:

- `@` at the start of a line: directives, plus sections when unindented, as snippets.
- The first word of a markup line: components in scope (imports and `@component`s whose names start with a
  capital) and HTML elements.
- An attribute name inside `tag(...)`, also on later lines of a multi-line list: the element's attributes, global
  attributes, `on:` events, `bind:value`, `bind:checked`, `show` and `style:`. The list is short and hand-kept
  (`html.ts`); the browser accepts anything else.
- An attribute name inside `Component(...)`: the props TypeScript would accept, asked inside the props object of the
  call in the shadow (`$$props(Name, {`). Props already passed are left out, and components written in `.ts` work
  too.
- A bare word in `@server`, `@client` or `@route`: `state`, `load`, `action`, `guard`, `params`, `query`.
- Anything inside embedded code: TypeScript's completion at the mapped offset. That includes `t.` schemas in
  `@server`, `@route` and action parameters, from Elysia's own types, so they stay current without a list here.
- Nothing inside text blocks and `@markdown`.

Incomplete expressions such as `{user.}` stay in the shadow (the parser keeps the code and reports WHIP2005), so
member completion works while typing. Item details (type and documentation) are filled in by
`completionItem/resolve`, which is only asked for the selected item.
