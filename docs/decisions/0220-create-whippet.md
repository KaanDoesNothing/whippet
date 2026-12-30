# 0220: `create-whippet`, the project starter

**Status:** accepted, 2026-12-30. Implements "`bun create whippet my-app` picks a template (minimal, content site,
app)" from [0004](0004-full-framework-scope.md) and the `create-whippet` item of the brief's tooling milestone
(milestone 8 in 0004's table).

## How it is invoked

Bun's docs (`bun create`, checked 2026-12-30) say that for a name without a local template, `bun create <name>`
hands over to `bunx create-<name>`; the two commands are equivalent. So the package is a plain CLI named
`create-whippet` with a `bin` of the same name, `src/cli.ts`, run directly by Bun (no build step, like
`whippet-lang`'s own `bin`). The docs do not say whether `bun create` forwards its own flags (`--no-install`,
`--no-git`) to the package, so the docs show flags with `bunx create-whippet`.

The package lives in `packages/create-whippet`, is `private: true` and is **never published** without the user
asking: `whippet-lang` itself is unpublished (both names were still free on npm on 2026-12-30). Until then it runs
from a checkout: `bun <checkout>/packages/create-whippet/src/cli.ts my-app --local <checkout>/packages/whippet`.

## Options

| Flag                          | Prompt                                 | Default when not asked |
| ----------------------------- | -------------------------------------- | ---------------------- |
| `[folder]`                    | Project folder                         | required               |
| `-t, --template <name>`       | Template (`minimal`, `content`, `app`) | `minimal`              |
| `--tailwind`, `--no-tailwind` | Add Tailwind CSS?                      | no                     |
| `--install`, `--no-install`   | Install dependencies with bun install? | yes                    |
| `--git`, `--no-git`           | Create a git repository?               | no                     |
| `--local <path>`              | (never asked; see 0222)                | registry version       |
| `-y, --yes`                   | ask nothing                            |                        |

**Prompts only in a terminal.** When stdin and stdout are TTYs, the command asks for whatever the flags left open
(with `node:readline/promises`, so no prompt library: one dependency less, see the rule in CLAUDE.md). Otherwise,
or with `--yes`, nothing is asked and defaults apply, except the folder, which must be given: guessing a folder
name in a script would write files somewhere unexpected. An unclear answer repeats the question.

**The folder** must not exist or must be empty (a lone `.git` is allowed, so `git init` first works). `.` creates
the project in the current folder, for the tutorial's "from an empty folder". The package name is the folder name
made into a valid npm name (lower case, other characters replaced by `-`), which also makes it safe to put into
template text (0221).

**After writing**, it runs `bun install` (with `process.execPath`, so the same Bun), then optionally `git init`,
`git add --all` and a first commit. A failed commit (no `user.name`) is only a note; a failed install exits with 1
and explains `--local`. It ends by printing the next steps (`cd`, `bun install` if skipped, `bun run dev`) and the
experiment notice.

Exit codes follow `whippet`: 0 created, 1 failed, 2 usage problem.

## Modules

`src/args.ts` (flags), `src/prompts.ts` (choices, with an injectable `ask`), `src/generate.ts` (files only, no
processes), `src/cli.ts` (`main(argv, io)` with injectable output and command runner, plus the entry point).
