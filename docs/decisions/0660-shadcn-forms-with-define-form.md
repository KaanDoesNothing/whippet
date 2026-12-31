# 0660: Form parts for `defineForm`

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md).

shadcn/ui's Form wraps react-hook-form and zod. In Whippet the checking is `defineForm` (0450): the same schema for a
plain post and a live action, with a message per field. The port keeps shadcn/ui's parts for the markup:

- `FormItem`, `FormLabel(for, invalid)`, `FormDescription(for)` (id `<for>-description`), `FormMessage(for, message)`
  (id `<for>-message`, always present so `aria-describedby` can name it, hidden while empty), and `FormField(name,
label, description, error)` which renders them around the control passed in.
- The control stays the caller's: an `Input`, `Select` or `Checkbox` call for a plain post, or an element with
  `inputVariants()` and `bind:value` in a live component, because a binding cannot pass through a call (0669).
- `examples/shadcn` has both: the profile form (no JavaScript needed, messages from `form.submitted()`) and an invite
  form whose action fails with `errors.email` or sends a toast.
