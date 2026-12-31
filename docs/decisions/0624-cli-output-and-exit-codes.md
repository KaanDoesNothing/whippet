# 0624: CLI output and exit codes

**Status:** accepted, 2026-12-31. Part of [0620](0620-public-api-audit.md).

## Decision

Every `whippet` command speaks the same way:

- **Messages and summaries** start with `whippet <command>: ` (`whippet make:migration: `, `whippet db: `), in lower
  case after the prefix, and end with a period where they are sentences. An unknown command is
  `whippet: unknown command "x". Run whippet help to see the commands.`
- **Listings** are not prefixed: diagnostics with code frames (`check`), file lists (`fmt`), tables (`db status`,
  `jobs`, `flags`), a task's JSON result and the usage text. The summary line after them is.
- **Exit codes:** `0` success, `1` problems found or the work failed, `2` a usage error (unknown option or command,
  a missing argument, a missing config or dependency the user must add). `whippet` with no command prints the usage
  and exits `2`; `whippet help` exits `0`.
- **Streams:** results and summaries on stdout, problems on stderr.
- `whippet build` runs the built server to prerender; the child's lines are prefixed `whippet build: ` by the
  parent, so the child prints them bare. `whippet start` (and a built `server.js`) says
  `whippet start: listening on <url>` and `whippet start: stopped`.

## Changes

The commands written before this record lacked the prefix in some messages:

| Command                         | Was                                                                                    | Now                                                                                      |
| ------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `check`                         | `No problems in 2 .whip files.`, `Found 1 error ...`                                   | `whippet check: no problems in 2 .whip files.`, `whippet check: found 1 error ...`       |
| `types`                         | `Wrote 1 declaration ...`, `Skipped ...`                                               | `whippet types: wrote ...`, `whippet types: skipped ...`                                 |
| `fmt`                           | `Formatted 1 of 2 files.`, `All 1 checked files are formatted.`, `Unknown option --x.` | `whippet fmt: formatted ...`, `whippet fmt: all ...`, `whippet fmt: unknown option --x.` |
| `dev`, `build`, `start`, `init` | usage errors without a prefix                                                          | `whippet <command>: <problem>`                                                           |
| `db`, `make:migration`          | thrown errors printed bare                                                             | `whippet db: ...`, `whippet make:migration: ...`                                         |
| `start`                         | `Whippet: listening on ...`, `Whippet: stopped`                                        | `whippet start: listening on ...`, `whippet start: stopped`                              |
| any                             | `Unknown command "x".`                                                                 | `whippet: unknown command "x". ...`                                                      |

`check`, `types` and `fmt` kept their exit codes; the other commands already followed them. `fmt`'s `Formatted
<file>` and `Not formatted: <file>` lines are a listing and stay bare.
