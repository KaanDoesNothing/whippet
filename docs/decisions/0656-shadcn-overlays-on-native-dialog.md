# 0656: Dialog, AlertDialog, Sheet and Drawer on the native `<dialog>`

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md). Follows the kit's 0522.

## Decision

- **The browser's modal `<dialog>`**, opened and closed by **invoker commands** (`commandfor` and
  `command="show-modal"`/`"close"`), so there is no browser code: focus moves in and back, the page behind is inert,
  Escape closes. `closedby="any"` closes Dialog, Sheet and Drawer on a backdrop click; AlertDialog uses
  `closedby="closerequest"` (Escape only) and `role="alertdialog"`, and its Cancel has `autofocus`.
- **Parts name their dialog with `for`**: `DialogTrigger(for="edit")`, `DialogTitle(for="edit")` (id `edit-title`,
  which the dialog's `aria-labelledby` names). shadcn/ui wires this through React context, which static components do
  not have. `title` and `description` props write the header for the common case; `hasDescription` sets
  `aria-describedby` when the caller writes its own description.
- **Triggers and closes are Buttons**, so they take `variant`, `size` and `class`.
- **Motion with CSS only:** `opacity`, `scale` and `translate` with `@starting-style` (`starting:open:`) and
  `transition-discrete`, off under reduced motion.
- `open` writes `data-w-modal`, which the runtime opens with `showModal()`, so an action can open a dialog (0522).
- **Sides are physical** (`left`, `right`), as in shadcn/ui; the kit's Drawer has logical `start`/`end`.

## Limits

The Drawer is not dragged (shadcn/ui uses vaul). Invoker commands and `closedby` are recent (0529); there is no
polyfill.
