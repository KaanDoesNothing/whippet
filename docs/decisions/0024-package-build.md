# 0024: What `bun run build` produces

**Status:** accepted, 2026-12-30

Inside the workspace, `whippet-lang` is consumed as TypeScript source: its `exports` point at `src/`, and Bun
runs that directly. `packages/whippet/build.ts` still bundles every public entry point (`.`, `./elysia`, `./bun`,
`./register`, `./runtime`, `./compiler`) with `Bun.build` into `dist/`, for target `bun`, with `elysia` and
`oxc-parser` left external.

The build proves that every entry bundles without missing modules, and gives a later publish its files.
Publishing will also need type declarations and `exports` that point at `dist/`; that is decided when
publishing is on the table. Nothing is published without asking.
