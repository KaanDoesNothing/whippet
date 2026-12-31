# 0691: The shadcn/ui port written as parts

**Status:** accepted, 2026-12-31. Uses compound components ([0690](0690-compound-components.md)); closes the
composition gap of [0680](0680-shadcn-port-remaining-gaps.md).

## Decision

The components 0680 left taking lists take nested parts too, written as in shadcn/ui. The list props stay and come
first; each component turns its parts into the same list (`menuEntries` in `menu-types.ts`, `commandGroups` in
`command.ts`), so one template renders both.

```whip
DropdownMenu(id="account" label="Account")
  DropdownMenuLabel My account
  DropdownMenuGroup
    DropdownMenuItem(value="profile" shortcut="⇧⌘P" on:select={open($event.detail)}) Profile
  DropdownMenuSeparator
  DropdownMenuCheckboxItem(bind:checked={statusBar}) Status bar
  DropdownMenuRadioGroup(bind:value={position})
    DropdownMenuRadioItem(value="top") Top
    DropdownMenuRadioItem(value="bottom") Bottom
  DropdownMenuSub
    DropdownMenuSubTrigger Invite users
    DropdownMenuSubContent
      DropdownMenuItem(value="email") Email
```

| Component                 | Parts                                                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| DropdownMenu, ContextMenu | DropdownMenuItem, -CheckboxItem, -RadioGroup (-RadioItem), -Label, -Separator, -Group, -Sub (-SubTrigger, -SubContent) |
| Menubar                   | MenubarMenu(label), whose parts are DropdownMenu's                                                                     |
| ToggleGroup               | ToggleGroupItem                                                                                                        |
| Command, CommandDialog    | CommandGroup(heading) with CommandItem, CommandItem, CommandSeparator                                                  |
| NavigationMenu            | NavigationMenuItem (its other content is the button's label) with NavigationMenuLink, NavigationMenuLink               |
| ResizablePanelGroup       | ResizablePanel, ResizableHandle                                                                                        |

- **Events from parts.** A part's events fire on its own element, where the parent spread its call's attributes:
  `on:select` on an item, `bind:checked` on a checkbox item, `bind:value` on a radio group (each radio item carries
  the group's attributes). The menu still sends `menuselect` from its root for any plain item; `checkedchange` and
  `radiochange` from the root are for listed entries only, so a handler on the menu does not see a part's change
  twice with two detail types. The field binding `bind:` adds for `checked` and `value` is dropped: a menu item is a
  button.
- **Labels are content.** A part's content replaces the listed entry's `label`. Command searches a part's text,
  read from its rendered content (cmdk's default), plus `keywords`; its `value` defaults to that text.
  CommandDialog's palette shows text only, so it lists a part's text, and its parts send `paletteselect`.
- **One name set for three menus.** ContextMenu and MenubarMenu take DropdownMenu's parts rather than copies named
  `ContextMenuItem` and `MenubarItem`: one set of 10 small files instead of three. The registry adds the parts to
  the items that use them.
- **ContextMenu's area** is its content that is not a part (plain `@children`), so the area and the items share
  one content as in shadcn/ui's ContextMenuTrigger and ContextMenuContent.
- **ResizableHandle** gets `orientation` (default `"vertical"`, the line between panels side by side) and writes
  `aria-orientation`. ResizablePanelGroup renders its panels and handles as parts and passes each handle the cross of
  its `direction`, so a stacked group's handles are horizontal separators.
- **Select** stays as it is: it renders the platform's `select`, whose `option` children already come from
  SelectItem content.

## Limits

- DropdownMenuSubContent lists items, labels, separators, checkbox items and radio groups, not groups: a group may
  hold a submenu, and parts that hold each other are a type that refers to itself (0690). Menus keep one level of
  submenus.
- A checkbox item written without `value` gets one of its own, so the menu can tell its items apart.
- A part's `on:select` in CommandDialog does not fire: the UI kit's palette renders its items from data in the browser.
