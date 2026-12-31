# 0659: Sonner-style toasts on the built-in toasts

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md).

- **`Toaster`** renders a hidden marker (`data-toaster-position`, `data-toaster-rich`) and imports `sonner.css`. The
  toasts themselves are Whippet's (0513): `toast()` in browser code, `dispatch("toast", ...)` in actions, and
  `toasts: true` for the script. No second toast system.
- **Styles:** the toasts script adopts its own stylesheet through the CSSOM after the page's, so `sonner.css` starts
  every rule with `html:root:root` to outweigh it. Corners and rich colors follow the marker through `:has()`. The
  tone shows as a dot (rich colors tint the whole toast); no images, so `img-src` needs nothing.
- **Limits:** no icons, action buttons, promise toasts or stacking animation; the built-in toast has a message, a
  tone and a duration.
