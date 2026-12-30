# 0222: Depending on an unpublished `whippet-lang`: `--local <path>`

**Status:** accepted, 2026-12-30.

## The problem

A generated project needs `whippet-lang`, which is not on npm. A project that names a version that does not exist
cannot install; a workspace reference (`workspace:*`) only works inside this repository.

## Decision

- Generated projects depend on **`"whippet-lang": "0.0.0"`**, the package's current version, so the templates are
  right the day it is published (the version must then be bumped in the templates with the package).
- **`--local <path>`** replaces that with `"file:<absolute path>"`, the path of a checkout's `packages/whippet`.
  The generator checks that the folder holds a `package.json` named `whippet-lang` before writing anything. Bun
  installs a `file:` folder as a copy (verified with Bun 1.5.0 on Windows: about one second, with `whippet-lang`'s
  own dependencies hoisted next to it), so a later change to the checkout needs `bun install` again.
- Without `--local`, `bun install` fails today (npm answers 404); the command then says to create the project again
  with `--local`. It does not guess a checkout from its own location: a project should not silently depend on
  wherever the starter happened to run from.

**Not chosen:** `link:` (needs a prior `bun link` in the checkout, one more step for the tutorial), a symlinked
`node_modules/whippet-lang` written by the generator (bypasses Bun's install of `whippet-lang`'s dependencies),
and `workspace:*` (only valid inside this repository).

## Tests

The tests use `--local` with the workspace's `packages/whippet` and install with `bun install --prefer-offline`,
which takes `elysia`, TypeScript, `@types/bun` and the Tailwind packages from Bun's cache (the workspace has
installed all of them), so the tests do not need the network once the workspace is installed.
