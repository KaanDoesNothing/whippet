# 0677: Resizable, Sidebar, InputOTP, and the partial components completed

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md); ports and completes items of
[0669](0669-shadcn-port-gaps.md).

## New

- **Resizable**: panels sized by classes (`defaultSize` from a fixed set of shares) and a ResizableHandle that is a
  WAI-ARIA window splitter (focusable `separator` with `aria-valuenow`); pointer drag with pointer capture and arrow
  keys change the two neighbouring panels' `flex-basis` through the CSSOM. `value` is bindable.
- **Sidebar**: SidebarProvider (client state for the narrow-screen sheet; `open` bindable; Ctrl/Cmd+B; a trigger
  anywhere inside, found by `data-sidebar="trigger"` on the provider's own click handler, which works for content
  passed in thanks to 0672), Sidebar (an `aside` landmark; hidden when collapsed, also from the keyboard), and static
  parts. Not ported: the icon-only collapsed mode, the cookie that keeps the state, and the floating and inset
  variants.
- **InputOTP**: one real input (autofill of one-time codes, paste, screen readers) drawn over slots, as the input-otp
  library does; `complete` when every slot is filled.

## Completed

- **DropdownMenu**: checkbox and radio items, labels, separators, shortcuts, submenus (0675).
- **Slider** with `range` renders SliderRange: two range inputs on one track, each labelled and submitted, a thumb
  cannot pass the other, and the filled part is an SVG `rect` whose `x` and `width` are attributes (no `style`).
- **Checkbox** with `indeterminate` renders CheckboxMixed, a client component whose input has `indeterminate={mixed}`.
  HTML has no attribute for that state, so the runtime now sets the `indeterminate` property when a browser
  attribute of that name changes, as it already set `checked` (one line in `applyTo`).
- **AvatarImage** hides on `error`, and checks once the page's script runs whether the image had already failed
  (`complete` with no `naturalWidth`), so the fallback under it shows.
- **Toasts**: decision 0678.
