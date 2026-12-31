# 0690: Compound components, a `children:` line and `@children expr`

**Status:** accepted, 2026-12-31. Builds item 1 of [0020](0020-next-wave.md); closes "composition as data" in
[0680](0680-shadcn-port-remaining-gaps.md).

shadcn/ui composes a menu from parts: `DropdownMenu` holds `DropdownMenuItem`s, `ToggleGroup` holds
`ToggleGroupItem`s. In Whippet a component could not see the calls in its content (0680), so those components took
their items as list props. This record lets a component receive the calls in its content as typed data and render
them itself.

## Syntax

```whip
// ToggleGroup.whip: the content is made of ToggleGroupItem calls.
@import ToggleGroupItem from "./ToggleGroupItem.whip"

@props
  value: string[] = []
  children: ToggleGroupItem
  ...attrs

@client

div(role="toolbar" {...attrs})
  @for part in children key part.props.value
    button(aria-pressed={value.includes(part.props.value)} {...part.attrs})
      @children part.content
```

```whip
// A caller writes the parts as ordinary calls; control flow around them works.
ToggleGroup(bind:value={formats})
  ToggleGroupItem(value="bold" aria-label="Bold") B
  @if italics
    ToggleGroupItem(value="italic") I
```

- **`children: A | B` in `@props`** declares the components the content is made of: one or more component names,
  joined by `|`, each a default import of a `.whip` file. It is the only `@props` line named `children` and has no
  default. In the component, `children` is then the list of the calls found in the content, in source order, each a
  `Part`:

  | field      | value                                                                                     |
  | ---------- | ----------------------------------------------------------------------------------------- |
  | `name`     | the part's name as listed (`"ToggleGroupItem"`), the union's discriminant                 |
  | `props`    | its declared props with their defaults applied, typed by its `@props`                     |
  | `attrs`    | every other attribute of the call, forwarded `on:` handlers and `bind:` included (0671)   |
  | `content`  | its default content, or `null`                                                            |
  | `slots`    | its named slots                                                                           |
  | `children` | its own parts, when its component has a `children:` line too (a submenu); otherwise empty |

- **`@children expr`** renders content held in a value: `@children part.content`, `@children part.slots.icon`.
  `null` and `undefined` render nothing. Plain `@children` in a component with a `children:` line renders the
  content that is not a part (text, elements, other components), so a context menu's area and its items can share
  one content.

No other syntax: rendering, events (`on:` on a part lands where the parent spreads `part.attrs`) and bindings reuse
what exists.

## Options considered

- **Context** (`@provide`/`@use`): children render themselves and read values the parent provides. It fits values
  known when the server renders (orientation, ids, sizes) but not the parent's client state: a radio item cannot
  show the group's current value, because browser code runs in one component's state. It needed two new directives
  and a way to scope providers on the client.
- **Typed slot collections** (chosen): the parent gets the calls as data and renders the markup with its own client
  state, so pressed toggles, checked menu items and Command's filter all work with the current `@client` rules. The
  same data feeds the list props (a component normalises both into one list), so the list props keep working.
- **A mix** would carry both costs; nothing in the shadcn port needs context once parts exist (the resize handle's
  orientation is a prop the group passes when it renders the handle part).

## How it works

- The compiler stays pure: a call site does not know whether its callee collects. Every content closure takes an
  optional collector (`$$c`) and passes it to the calls written directly in it (through `@if`, `@for` and
  `@match`). A component with a `children:` line runs its content once with a collector before it renders: a call
  of a listed part is recorded and renders nothing, any other call is skipped. Plain `@children` runs the content
  again with a collector that skips the parts and renders the rest.
- Each compiled component with props has `resolve(props)`, which applies the defaults and splits declared props
  from the rest, and a component with a `children:` line has `parts()`, the listed components; a part whose
  component has `parts()` has its own content collected the same way.
- Collection happens on the server, at render time. The parent's browser code sees parts through captures like
  any other server value (their content is HTML already rendered into the page).

## Checks

- WHIP2008: a `children:` line that is not `Name | Name ...`, or that has a default.
- WHIP3032: a listed name that is not a default import of a `.whip` file, or a `children:` line in a live
  component (an action re-renders without its caller's content); `@children expr` in a live component is WHIP3013
  as `@children` is, and inside a client-rendered block WHIP3026.
- `whippet check` (WHIP5007): a call in the content of a component with a `children:` line must be one of its parts,
  unless the component writes plain `@children` (its parts type then carries an `"@rest"` key); `part.props` is
  typed by the part's `@props`, `children` by the parent's line, `@children expr` takes `Content | null | undefined`.
  The check compares component types, so a component whose props match a part's exactly passes it.

## Limits

- Parts may not hold each other in a cycle (A lists B, whose parts list A): the parts type would refer to itself,
  which TypeScript reports. DropdownMenuSubContent lists items directly for this reason (0691).

- Parts are found among the calls written directly in the content, through control flow. A part inside an element or
  inside another component's content is not found: write the part at the top of the content.
- Collecting runs the content's code once more for plain `@children`; its calls of other components render once.
- A client-rendered block (a loop over client state) cannot produce parts, as it cannot render components (WHIP3026).
