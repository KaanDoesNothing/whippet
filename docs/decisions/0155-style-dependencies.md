# 0155: Style packages as optional peers and test dependencies

**Status:** accepted, 2026-12-30. One record per CLAUDE.md's "each new dependency gets a decision record", covering
the five packages styles need. None is a dependency of `whippet-lang`: each is an **optional peer dependency**
(0153), installed by a project only when it uses the feature, and a **root `devDependency`** of the repository so
the tests can exercise the real tools.

| Package                | Version  | Why                                                       | Alternatives considered                                                  |
| ---------------------- | -------- | --------------------------------------------------------- | ------------------------------------------------------------------------ |
| `sass`                 | `^2.3.0` | `@style scss`, `@style sass`, `.scss` and `.sass` imports | `sass-embedded` (native binary per platform; same API); none other       |
| `less`                 | `^4.9.1` | `@style less`, `.less` imports                            | none: Less has one implementation                                        |
| `postcss`              | `^8.5`   | the project's `postcss.config.*`, and runs Tailwind       | Lightning CSS (no plugin ecosystem, and no config file convention)       |
| `@tailwindcss/postcss` | `^4.3.5` | `tailwind: true` (0154)                                   | `@tailwindcss/cli` (a process per build), `@tailwindcss/node` (internal) |
| `tailwindcss`          | `^4.3.5` | what `@import "tailwindcss"` resolves to                  | none                                                                     |

The peer ranges accept Sass 1.80+ (the modern `compileString` API with `syntax`) and 2.x, Less 4, PostCSS 8.4+ and
Tailwind 4.

## Notes

- `sass` is pure JavaScript (Dart Sass compiled to JS); `less` is pure JavaScript; `postcss` is pure JavaScript.
  `@tailwindcss/postcss` brings `@tailwindcss/oxide` and `lightningcss`, which ship prebuilt native binaries;
  the docs site already installs both through `@tailwindcss/cli` (0041), so no new kind of install step appears.
- Whippet reaches these packages through runtime checks rather than their type declarations, so a project without
  them type-checks, and `less` (which ships no types) needs no `@types/less`.
- Stylus stays out, as 0005 decided.
