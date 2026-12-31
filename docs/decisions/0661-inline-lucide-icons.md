# 0661: The port's icons are inline Lucide paths

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md).

shadcn/ui uses `lucide-react`. The port needs ten icons (x, check, chevrons, ellipsis, circle, search, minus), so
`LucideIcon.whip` draws them as inline SVG paths copied from Lucide (ISC; the Feather-derived ones also MIT, both in
`LICENSE.md`). Inline SVG needs no request, no icon set (`whippet-lang/icons`, 0463, would need
`@iconify-json/lucide` installed in every app) and no `img-src` entry. Icons are `aria-hidden`; the control around
them has the name. Apps use `whippet-lang/icons` for their own icons.
