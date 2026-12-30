# 0041: Tailwind CSS for the docs site

**Status:** accepted, 2026-12-30

## Decision

The docs site is styled with Tailwind CSS 4 through its official CLI: `tailwindcss` and `@tailwindcss/cli`
(`^4.3.5`), dev dependencies of `apps/docs` only. `apps/docs/src/styles.css` starts with `@import "tailwindcss"`,
scans `.whip` files with `@source`, and switches dark mode with a `.dark` class
(`@custom-variant dark (&:where(.dark, .dark *))`) so the reader's choice can override the system setting.

Page content (headings, paragraphs, lists, tables, code) is styled by element under `.doc`, so pages stay plain
markup. Layout and components use utility classes.

## Why

The user asked for Tailwind. The CLI needs no bundler integration, and Tailwind's scanner reads `.whip` files as
plain text, which works without a plugin.

## Notes

- Utility classes with a variant or a slash (`dark:bg-zinc-950`, `bg-white/90`) go in a `class="..."` string.
  The `.class` shorthand and conditional classes are not used for them, because their names contain `:` or `/`.
- `@parcel/watcher` (used by the CLI's `--watch`) has a blocked postinstall that only builds from source when no
  prebuilt binary exists. It is not trusted, and not needed: the docs build does not use `--watch`.
