# 0580: `whippet make` and `whippet make:<kind>`

**Status:** accepted, 2026-12-30. Implements the generators of item 6 of [0017](0017-full-stack-framework.md).

`whippet make <kind> <name>` writes new files for one kind; `whippet make:<kind> <name>` is the same command, for
people used to Laravel's `make:model`. `whippet make list` (or `whippet make` alone, which exits with 2 as a usage
error) prints every kind, including those modules add (0582).

Kinds: `page`, `layout`, `component`, `live`, `api`, `middleware`, `model`, `migration`, `factory`, `seeder`,
`job`, `event`, `listener`, `notification`, `email`, `policy`, `task`, `module` and `test`. Each writes into the
folder the framework reads (the conventions' folders, and the ones the data, jobs, events, notifications and
accounts records chose: `app/models`, `app/db/factories`, `app/db/seeders`, `app/jobs`, `app/events`,
`app/listeners`, `app/notifications`, `app/policies`, `modules/`).

- **Never overwrite.** When any target exists, nothing is written, the files are named and the exit code is 1;
  `--force` replaces them and the output says `(replaced)`. Files that are shared setup rather than the thing
  asked for (`bunfig.toml`, `test/preload.ts` for `make test`) are written only when missing and never conflict.
- **Prints what it did:** one `whippet make: created <path>` line per file, then a hint for the next step (add the
  model to `defineData`, run `whippet make migration`, import the policy once).
- **No registries are edited.** Whippet finds files by folder: pages, routes, middleware, tasks, jobs, listeners
  and notifications need no list. The places that do need a line (`modules` in the config, models in `defineData`,
  a seeder in `app/db/seed.ts`, a policy import) are the developer's code, which a generator should not rewrite
  with string edits; the hint says what to add. The docs site's NAV is not an app registry.
- **`migration` is delegated** to `whippet make:migration` (0554), which compares the models with the snapshot.
  `make:migration` stays its own command, owned by the data layer.
- Names are checked before anything is written (0581); paths a module's generator returns must stay inside the
  project (0582).

Considered: prompting for missing names (Laravel does). Not done: the command must work in scripts and CI without a
terminal, and a usage message is as quick to act on.
