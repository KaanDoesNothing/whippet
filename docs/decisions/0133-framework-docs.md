# 0133: Docs for the framework core

**Status:** accepted, 2026-12-30. Part of milestone 3's docs (plan item 8); follows [0040](0040-docs-site-built-with-whippet.md).

## Pages

The sidebar gains two sections. **Guides:** pages and routing, layouts, sessions and sign-in, configuration,
adding Whippet to an existing Elysia app, deploying. **Concepts:** the security model, which starts the threat
model the brief asks for (escaping, cross-site check, keys, session cookies, rate limits behind proxies, and the
milestone 5 facts that snapshots are signed but not encrypted and can be replayed). **Reference** gains the
`whippet` command, `whippet-lang/auth` and `whippet-lang/session`. Home, the README and the file-structure page
now say that milestones 1–3 are built.

## Every sample is checked

The existing rule (0040) is that the docs never show unchecked code. The framework pages need TypeScript files
(configs, `app/server.ts`) that use Bun and Elysia types, and pages with `@route`, which the build cannot render
without a request. So:

- **Quoting the examples.** `page.snippet("examples/site/...")` highlights files of `examples/site` and
  `examples/dropin` as they are. Those files are compiled by `whippet check examples/site`, type-checked by
  `tsc -p` and tested by `examples/site/test`, so the sign-in shown in the guide is the one that is tested.
  Copies would drift.
- **`src/samples/framework/`** is a small project with its own `tsconfig.json` (Bun types, and a `paths` entry
  for `elysia`, which the docs package does not depend on). `lib/typecheck.ts` runs `whippet check` on it during
  the build, and a type error in one of its `.ts` files stops the build, as one in a `.whip` sample already did.
  The main samples project excludes the folder. Its `.whip` files are compiled and checked but not rendered.

## Not done

- The error pages for codes added by other milestone 4 work (WHIP3006, WHIP3007, WHIP4002, WHIP6008 at the time
  of writing) belong to that work.
- A page cannot quote a part of an example file; guides show whole files.
