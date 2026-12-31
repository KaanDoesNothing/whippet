# 0669: Gaps found while porting shadcn/ui

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md). Raised for review; nothing here is built.

## Framework

1. **Handlers and bindings on component calls.** `Button(on:click={save()})` and `Input(bind:value={name})` are still
   refused, so the port documents "a handler around it" and `inputVariants()` on an element. Proposed design: with
   a rest prop (0652), the caller's compiler turns `on:` and `bind:` on a call into the same `data-w-on` / binding
   attributes it writes on elements and passes them in the rest object; the callee's `{...attrs}` puts them on its
   element. This works when the callee has no browser root of its own (static components, which every port
   component with a field or button is); for callees with `@client` it needs 0521's slot ownership. Touches the client
   planner, the live rewriter, analysis (WHIP2004), the shadow (`$event` types) and the formatter.
2. **Component-emitted events** (`on:select` on a call for an event the component dispatches) follow from 1.
3. **Slot content ownership** (0521) blocks shadcn/ui's composed parts (`DropdownMenuItem` inside
   `DropdownMenuContent`) for components with browser code.
4. **`as` / polymorphic element:** not added. `href` covers Button and Badge; `CardTitle(level)` covers headings.
   A dynamic tag would need a new codegen path and shadow typing per tag.
5. **The UI kit's CSS is unlayered** (0653): Tailwind v4 utilities cannot override it. Proposal: wrap each kit
   stylesheet in `@layer components` (Tailwind's own layer name; a plain layer in apps without Tailwind), which keeps
   0523's promise, and move `kit.css` there too. It changes cascade order for every kit user, so it needs its own
   record and a run of the kit's e2e suite.

## Components not ported, or ported in part

- Not ported: Command (inline), Context Menu, Menubar, Navigation Menu, Hover Card, Calendar and Date Picker,
  Carousel, Chart, Resizable, Scroll Area, Sidebar, Toggle and Toggle Group, Input OTP, Collapsible, Aspect Ratio,
  Field (shadcn/ui's newer form layout).
- DropdownMenu without sub-menus, checkbox and radio items, labels, separators and shortcuts (the kit's items are
  plain); Slider with one thumb and no filled track; Select's open list is the platform's; no indeterminate
  Checkbox; AvatarImage does not fall back on a broken image; the Drawer is not dragged; Sonner without icons or
  actions.

## Process

- `bun run check` and the full e2e suite were not run for this change (machine memory). The docs site was built, and
  `docs:a11y`'s checks ran on the new and changed pages (42 pages, both themes, 360 px and keyboard); the unit tests
  and `examples/shadcn`'s e2e suite ran on their own.

**Update (2026-12-31):** decisions 0670 to 0679 build what this record raised; [0680](0680-shadcn-port-remaining-gaps.md)
lists what is still open.
