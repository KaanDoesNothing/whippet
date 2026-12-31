# 0581: Generator templates are checked files laid out like a project

**Status:** accepted, 2026-12-30. Part of [0580](0580-make-command.md).

The templates live in `packages/whippet/templates/make/`, laid out like an app: `app/pages/page.whip`,
`app/models/__model__.ts`, `app/db/factories/__model__.ts`, `app/listeners/listener.ts`, `modules/module.ts`, ... A
template that imports another (a factory imports its model, a seeder its factory, a listener its event) uses the
same relative path the generated file will use, so the imports resolve in place.

**Placeholders are valid code.** They are words like `__Name__`, `__camel__`, `__modelPlural__`, `__eventCamel__`
and `__title__`: identifiers in TypeScript, plain text in strings and templates. So the `.ts` templates are part of
the root `tsconfig.json` (`packages/whippet/templates/make`) and of ESLint's type-aware rules, and a change to an API
they use breaks `bun run typecheck` and `bun run lint` at once. A line holding `__param__` is repeated once per route
parameter, which is how a page or server route for `blog/[slug]/[id]` gets one schema line per part. `fill` throws
when a placeholder is left over, so a template typo fails the tests instead of reaching a project.

The `.whip` templates are linted by the Whippet ESLint plugin in place and compiled and type-checked by the tests
through `whippet check` on a generated project (0588).

**Names.** Plain names start with a letter and use letters, digits, `-`, `_` and spaces (at most 64), which keeps
every spelling a valid identifier and file name; they are split into words and spelled as `kebab`, `Pascal`,
`camel`, `Title`, `camelPlural` and `snake_plural` (simple English plural rules, documented as a limit). Route paths
(`page`, `api`, `layout`) are lower-case parts, `[param]` or a last `[...rest]`, the router's own rules (0210).
Component names may sit in lower-case folders (`forms/user-card` is `app/components/forms/UserCard.whip`).

What the templates contain follows the conventions: `define*` default exports where the framework loads the file,
`t` schemas, a guard on the live component (`requireSession`, which the ESLint rule `whippet/require-guard` asks
for), `ctx.log` and `log` for output, and a one-line comment saying what the file is and how it is used.
