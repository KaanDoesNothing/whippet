# 0154: `tailwind: true`

**Status:** accepted, 2026-12-30. Implements the "first-party Tailwind integration" of
[0004](0004-full-framework-scope.md) and [0005](0005-styles-and-preprocessors.md); milestone 4, item 6.

## Option

`tailwind?: boolean | { input?: string }` in the plugin options, and therefore in `whippet.config.ts` (0114).

- `true`: the input is `@import "tailwindcss";`, processed as if it were `whippet-tailwind.css` in the project root.
- `{ input: "app/tailwind.css" }`: the project's own file, relative to `root`, which starts with
  `@import "tailwindcss";` and may add `@theme`, `@source`, `@custom-variant` and plain CSS, as the docs site does
  (0041).

## How it builds

Through Tailwind's official PostCSS plugin, `@tailwindcss/postcss`, with `base` set to the project root, run with
`postcss`. Those two packages and `tailwindcss` are optional peer dependencies (0153). The other ways in were
checked against the current Tailwind 4 docs:

- the CLI (`@tailwindcss/cli`, what the docs site uses) means spawning a process per build and parsing its output;
- `@tailwindcss/node` and `@tailwindcss/oxide` (compile plus scanner) are what the CLI and the Vite plugin use
  internally, but are not documented as an API;
- the PostCSS plugin is documented, scans sources itself, and reuses the PostCSS loading Whippet needs anyway.

**Scanning:** Tailwind's automatic source detection from `base`. It reads every file git does not ignore as plain
text, skipping `node_modules`, binary files, CSS files and lock files, so `.whip` and `.md` files are scanned
without a plugin or an `@source` line (0041 relied on the same for the CLI). A project that wants a narrower scan
writes its own input with `source(none)` and `@source`.

## Where it goes

First in every page's styles (0152), so component styles can override utilities. The plugin builds it on the first
page and keeps it for the life of the process; `whippet dev` starts a new process after every change (0120), so it
never goes stale. A failed build is a server error for that request and is retried on the next. `whippet build`
writes it once as its own hashed file, linked from every page before the page's own stylesheet.
