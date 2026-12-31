# 0675: Menus, Command, NavigationMenu and HoverCard

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md); ports and completes items of
[0669](0669-shadcn-port-gaps.md).

## Menus

- **One menu engine, `MenuPanel.whip`**, a client component of the port (not the UI kit's DropdownMenu, whose items
  are plain): the WAI-ARIA menu pattern with plain items and links, checkbox and radio items, labels, separators,
  shortcuts and one level of submenus. The entries are data, typed in `menu-types.ts`
  (`{ type: "checkbox", label, value, checked }` and so on), because the menu's keyboard and checked state need them
  together; shadcn/ui's nested parts would be content the menu's browser code cannot see.
- Plain items send `menuselect` and close; checkbox and radio items stay open and send `checkedchange`
  (`{ value, checked }`) and `radiochange` (`{ group, value }`). All three are declared events (0671).
- **DropdownMenu** is a trigger and a MenuPanel bound to it (`bind:open`, 0671): the first port component that uses a
  binding between two of its own client components.
- **ContextMenu** opens the same panel at the pointer on `contextmenu`, or at the area's corner with Shift+F10 or the
  Menu key; the area is a focusable named group with `aria-keyshortcuts`. The panel is placed with the CSSOM, never a
  `style` attribute.
- **Menubar** is a WAI-ARIA menubar of DropdownMenus whose triggers are `menuitem`s with roving focus; Left and Right
  move the open menu along.
- Escape on a DropdownMenu or ContextMenu wrapper closes it even before focus has moved into the menu (focus moves
  after the panel shows).

## Command, NavigationMenu, HoverCard

- **Command** is the command menu inline (CommandDialog stays the dialog form on the UI kit's palette): a combobox
  over a grouped listbox, filtered on labels and `keywords`, Enter chooses, `on:commandselect`.
- **NavigationMenu** is WAI-ARIA disclosure navigation: buttons that open panels of links, Escape and focus or pointer
  leaving close them; `current` sets `aria-current="page"`.
- **HoverCard** shows on hover (after a delay) and focus with CSS, and Escape hides it until the pointer or focus
  leaves (WCAG 1.4.13). The card is a preview hidden from assistive technology, so its content is text only.
