# 0878: A built app links the shared stylesheet for pages the build did not see

**Status:** accepted, 2027-01-01. Found by the tracker dogfood app ([0025](0025-dogfooding.md) item 1, findings in
[0870](0870-dogfooding-findings.md)). Extends the extracted stylesheets of [0152](0152-styles-in-the-page-head.md) and
the per-page manifest of `whippet build`. No syntax change, no new dependency.

## Problem

The built tracker (`whippet build`, then `bun dist/server.js`) answered `/login`, `/signup` and
`/auth/forgot-password` with 500:

```text
ENOENT: no such file or directory, open '.../examples/tracker/dist/app/tailwind.css'
  at buildTailwind (styles/tailwind.ts) at head (styles/page.ts)
```

The build extracts one stylesheet list per page of `app/pages` into `_whippet/styles/manifest.json`. A page outside it,
such as the ready-made accounts pages, which live in the package, fell back to compiling Tailwind at request time,
which needs the Tailwind input and packages next to the server: `dist/` has neither. Every app with `tailwind` and
`accounts` had a production sign-in page that failed, and development, which compiles Tailwind, never showed it.

## Decision

- The manifest also lists `shared`: the stylesheets every page links (Tailwind's, when the app uses it).
- In a built app (a manifest exists), a page without its own entry links the shared stylesheets and inlines the
  styles of the components it rendered, as a page of an app without Tailwind always did. It never compiles Tailwind.
- A manifest from an older build, without `shared`, gives such pages their inline styles only: unstyled by Tailwind,
  but no longer an error. Rebuilding adds `shared`.

## Limits

Tailwind classes used only by a page outside `app/pages` are not in the shared stylesheet unless Tailwind's sources
include that page's file; the accounts pages use their own `@style` and the UI kit's variables, not utilities.
