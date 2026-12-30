# 0331: The tutorial is a checked project, tested from an empty folder

**Status:** accepted, 2026-12-30

Milestone 8 is done when "a new user can finish the tutorial from an empty folder". The brief asks for "a
ten-minute tutorial that ends with a working live todo list".

## Decision

- `/tutorial` starts with `create-whippet todo --local <checkout>/packages/whippet --yes` (the package is not
  published, decision 0222) and quotes the starter's own `app/pages/index.whip` from
  `packages/create-whippet/templates`, so the page cannot drift from what the starter writes. `lib/samples.ts` now
  reads those templates as snippets.
- Every file the reader writes is under `apps/docs/src/samples/tutorial`, a project of its own with Bun types, like
  `framework/` (0133): `app/` holds the final files and `steps/` the intermediate ones. `steps/todos.ts` re-exports
  `app/todos.ts`, so a step's `import ... from "../todos"` is exactly the line the reader types. `lib/typecheck.ts`
  runs `whippet check` on it, so its `.ts` and `.whip` files are type-checked in every docs build.
- The tasks live in memory, shared by every visitor: no database, no sessions, so it fits in ten minutes. The
  tutorial says so and links to sessions for per-user lists.
- `apps/docs/test/tutorial.e2e.ts` is the acceptance check. It runs `create-whippet` into an empty temp folder,
  installs it from Bun's cache, copies `tutorial/app` in, runs `bun run check` ("No problems in 3 .whip files"),
  `bun run build` and `bun run start`, then in Chromium adds an empty task (the message appears), adds two, ticks
  one off, removes one, checks the page never reloaded, and runs axe. It is part of `bun run e2e`.

## Consequences

- A change to the starter, the compiler or the runtime that breaks the tutorial fails CI.
- The test takes a few seconds, most of it the install.
