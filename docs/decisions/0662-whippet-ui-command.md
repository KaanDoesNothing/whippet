# 0662: `whippet ui init`, `add` and `list`

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md). Reuses the conventions of `whippet make` (0580).

## Decision

- **`init`** writes the theme into the Tailwind input (creating `app/tailwind.css`, or adding the imports after
  `@import "tailwindcss"` and the variables at the end of the input the config names; a file that has the theme is
  left alone), turns on `tailwind: { input }` and `colorMode: true` in `whippet.config.ts`, writes
  `whippet-ui.json`, and prints the Tailwind packages still missing from `package.json`. `--base-color` picks a
  preset; `--force` replaces `whippet-ui.json`.
- **Editing the config** is an exception to 0580's "no registries are edited", because the request asked for it and
  the change is two keys: it inserts them after the one `defineConfig({` or replaces `tailwind: true`, prints each
  change, and when the config does not have that shape prints the lines to add and exits with 1.
- **`whippet-ui.json`** has the fields of shadcn/ui's `components.json` (`style`, `rsc`, `tsx`, `tailwind.css`,
  `tailwind.baseColor`, `aliases.utils/components/ui`, `iconLibrary`), so it reads the same and validates against
  its schema, plus an optional `registry`. Paths that leave the project are ignored.
- **`add`** resolves dependencies, prints every file first, skips identical files, and refuses (exit 1, nothing
  written) when a file differs unless `--overwrite`, like `make --force`. `--all` adds every item. It writes
  `LICENSE.md` once. npm packages an item lists are printed, not installed.
- **`list`** prints names and descriptions and marks items whose files are all present.
- Output follows 0624: `whippet ui: ...` lines, file lists bare, exit 0/1/2.
