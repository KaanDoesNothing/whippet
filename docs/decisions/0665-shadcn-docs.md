# 0665: The shadcn components section of the docs

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md).

- A NAV group "shadcn components": overview (with the credit and MIT notice), theming, `whippet ui`, `cn` and
  `variants`, then one page per registry item, each with a checked sample from `src/samples/shadcn/` rendered live,
  How it works, Keyboard where it has one, Options and Limits.
- Live examples render in `ShadcnDemo` frames. `app/shadcn-demo.css` defines the neutral theme on `.shadcn-demo` (and
  the toast region) only, so the rest of the site keeps its palette; `:root` sets `--radius: 0.5rem`, which keeps
  Tailwind's own radii for the site once `theme.css` maps them to `--radius`.
- The composition reference and the components guide document `class` and rest props; the CLI reference lists
  `whippet ui`.
