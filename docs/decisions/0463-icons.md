# 0463: `Icon` from `whippet-lang/icons`, inlined from Iconify sets at build time

**Status:** accepted, 2026-12-30. Part of [0460](0460-built-in-extras.md).

## Decision

`@import { Icon } from "whippet-lang/icons"` and `Icon(name="lucide:check" size={20} label="Done" class="…")`. No new
syntax: `Icon` is an ordinary component (a `component()` written in TypeScript), so `whippet check` types its props.

- **Source:** Iconify's JSON packages, `@iconify-json/<prefix>`, which the project installs, for example with
  `bun add -d @iconify-json/lucide`. They are optional: no package of Whippet's depends on them, and `peerDependencies` cannot
  name a pattern, so the guide and WHIP3020's suggestion give the command. One package per set keeps installs
  small; `@iconify/json` (all sets, 400 MB) is not used. `@iconify-json/lucide` is a dev dependency of the workspace
  for the example and tests (this record covers it).
- **Build time:** the compiler stays pure. `compileTemplateFile` (used by the Bun and Vite loaders) calls
  `templateIcons`, which parses a template that imports from `whippet-lang/icons`, finds every call of the local
  name (`{ Icon as Glyph }` too) at any depth, and looks each `name` up (aliases, with their flips and rotations).
  The icons found are appended to the compiled module as `addIcons({...})`, importing the record by its path like
  the runtime (0031); `Icon` renders from that record. Only the icons a template uses are in its module.
- **Errors**, at the attribute, with a docs page each:
  - **WHIP3020 Unknown icon:** no such icon (suggests the closest name of the set by edit distance), set not
    installed (suggests the install command), or not `set:icon`.
  - **WHIP3021 Icon name not written as text:** an expression or no `name`. A dynamic name would need every icon of
    every set at runtime; one `Icon` per name in `@if` or `@match` keeps the build-time guarantee.

  Both are loader diagnostics in the analysis range, like WHIP3006, so the error pages are marked unchecked.

- **Output:** `<svg xmlns width height viewBox focusable="false" aria-hidden="true">` with the set's body, `1em`
  by default, `currentColor` from the set. With `label`: `role="img" aria-label="…"` instead of `aria-hidden`.
  `label` and `class` are escaped; `size` must be a number or a CSS length. No browser code.

## Not chosen

- **A built-in element without an import:** the analyzer would have to know a component name that no file declares,
  and auto-imports (0446) already offer implicit names to those who want them.
- **A helper returning HTML (`@html icon("…")`):** raw HTML in templates is the exception, and a call is harder to
  find and check at its exact position than a component.
- **Fetching icons at runtime** (Nuxt Icon's client mode): a request per icon and no compile-time check.
- **A project folder of SVG files as a set:** later, if asked for; imported SVG images work today.
