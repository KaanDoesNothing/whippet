# 0655: Static components of the port

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md).

Button, Badge, Card (Header, Title, Description, Action, Content, Footer), Input, Textarea, Label, Separator,
Skeleton, Alert (Title, Description), Avatar (Image, Fallback, Group), Breadcrumb (List, Item, Link, Page,
Separator, Ellipsis), Pagination (Content, Item, Link, Previous, Next, Ellipsis) and Table (Header, Body, Footer,
Row, Head, Cell, Caption).

## Decision

- Each part is one element with shadcn/ui's classes merged with the caller's `class` by `cn()`, shadcn/ui's
  `data-slot` attribute, and the caller's other attributes (0652). No browser code.
- **`href` instead of `asChild`** on Button and Badge: shadcn/ui's `asChild` is mostly used to make a link look like a
  button. Disabled links get `aria-disabled` and leave the tab order. `buttonVariants()`, `badgeVariants()`,
  `inputVariants()`, `textareaVariants()` and `selectVariants()` are exported for elements that need the look and
  something a call cannot carry (a handler, a binding).
- **Accessibility additions:** `CardTitle` takes `level` (a `role="heading"` with `aria-level`); `Table` takes
  `label`, which makes its scrolling container a named, focusable region; `Skeleton` is `aria-hidden`; decorative
  `Separator`s have `role="none"`.
- **Departures from shadcn/ui's classes, all for WCAG AA in axe:** the destructive Alert's description uses
  `text-destructive` instead of `text-destructive/90`; AvatarFallback's initials use `text-foreground` instead of
  `text-muted-foreground` (4.3:1 on `bg-muted`); the Slider shows a focus ring on itself, not only on its thumb
  (0657); and buttons add `motion-reduce:transition-none`, so colors do not animate when the theme switches under
  reduced motion.
