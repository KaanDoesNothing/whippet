# 0043: ESLint runs under Bun

**Status:** accepted, 2026-12-30

## Decision

The repository's ESLint config is `eslint.config.ts`, and `bun run lint` runs `bun --bun eslint . --max-warnings 0`.

## Why

ESLint loads a TypeScript config natively under Bun and Deno. Under Node it needs the extra `jiti` dependency,
or Node 22.13+ with an experimental flag. Running ESLint under Bun, which the project requires anyway, avoids
that dependency.

## Config

- `js.configs.recommended`, `tseslint.configs.strictTypeChecked` and `stylisticTypeChecked`, with
  `projectService`, for every `.ts` file; `eslint-config-prettier` last so formatting is Prettier's alone.
- One change from the presets: `restrict-template-expressions` allows numbers and booleans, which read clearly
  in messages. Objects and nullish values remain errors.
- Non-null assertions are allowed in tests only.
- `apps/docs/src/samples` is ignored: those files are shown in the docs, and they import `.whip` files and
  entry points as an application would.
