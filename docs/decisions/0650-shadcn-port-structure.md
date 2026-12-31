# 0650: Where the shadcn/ui port lives and what it is made of

**Status:** accepted, 2026-12-31. Implements [0018](0018-shadcn-port.md).

## Decision

- **Inside `whippet-lang`, under `src/ui/shadcn/`**, next to the UI kit it builds on (0520), not a new
  `packages/whippet-shadcn`. The components depend on exactly this compiler, runtime and kit; a second package
  would need its own version, build and docs, and the copied files would import it anyway. No new dependency.
- **The folder is the registry.** Each component is one or more `.whip` files (`Card.whip`, `CardHeader.whip`, ...)
  plus `*-variants.ts` modules for shared class lists, listed in `registry.json` in shadcn/ui's registry format
  (0663). `whippet ui add` copies them into the app (0662). The folder also holds `theme.css` and `kit.css` (0653),
  `themes.ts` (the presets), `sonner.css` (0659) and `LICENSE.md`.
- **Two ways to use them**, as shadcn/ui intends the first: copy them (`whippet ui add`), or import them by path from
  the package, `@import Button from "whippet-lang/ui/shadcn/Button.whip"`, which the docs samples do. Package
  exports: `./ui/shadcn/*.whip`, `./ui/shadcn/*.css` and `./ui/shadcn/*-variants`. `theme.css` has `@source "./"`,
  so Tailwind scans the components in the package too.
- **Names, props and variants are shadcn/ui's** ("new-york" style, Tailwind v4 class lists), adapted where Whippet
  differs: `class` instead of `className` at the call (0651), `href` instead of `asChild` (0655), a `for` prop that
  names the dialog a part belongs to (0656), events instead of `onX` callbacks (0528).
- **How each component is built** follows 0018: native elements where the platform has the behaviour (dialogs,
  form controls, 0656 and 0657), the UI kit where it has it (0658), plain styled markup otherwise (0655).
- **Licence.** shadcn/ui is MIT; Lucide (the icon paths, 0661) is ISC; Sonner (the toast look, 0659) is MIT.
  `LICENSE.md` carries the notices and `whippet ui add` writes it next to the copied components.

## Framework changes the port needed

Following the lead's request to grow Whippet where a port needs it: `class` on component calls (0651), rest props
`...attrs` (0652) and the class helpers `cn()` and `variants()` (0654). Component events and two-way bindings on
calls were designed but not built (0669).
