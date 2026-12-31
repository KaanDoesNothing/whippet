---
title: Generators
description: "whippet make: pages, layouts, components, live components, server routes, middleware, models, migrations, factories, seeders, jobs, events, listeners, notifications, emails, policies, tasks, modules and tests, from checked templates."
imports:
  Snippet: ../../../components/Snippet.whip
---

`whippet make` writes the first version of a file, in the folder the framework reads it from and in the style of the rest of these docs. Every kind has a template that is type-checked and linted with Whippet itself, so what you get passes `whippet check` before you change a line:

::Snippet(file="framework/make.sh")

## How it works

`whippet make <kind> <name>` and `whippet make:<kind> <name>` are the same command. The name is checked first, then turned into the spellings the template needs: `blog-post` becomes `BlogPost` for a component, `blogPosts` for a model's variable and `blog_posts` for its table. Pages and server routes take a path with `[param]` and `[...rest]` parts, and their templates get a `params` schema for each part.

Each file is written only when it does not exist. When one does, nothing is written, the command names the file and exits with 1; `--force` replaces it. Every created file is printed, followed by the next step when there is one, such as running `whippet make migration` after a model.

`whippet make` never edits files you already have: config, `app/db.ts` and `app/db/seed.ts` stay as they are, and the hint tells you what to add. The test kind also writes `bunfig.toml` and `test/preload.ts` when they are missing, because tests need them to import templates.

| Kind | Writes | Made with |
| --- | --- | --- |
| `page <path>` | `app/pages/<path>.whip` | `@route` |
| `layout <folder>` or `layout root` | `app/pages/<folder>/_layout.whip` | `@children` |
| `component <Name>` | `app/components/<Name>.whip` | `@props` |
| `live <Name>` | `app/components/<Name>.whip` | `@server`, a guard, state and an action |
| `api <path>` | `app/api/<path>.ts` | `defineRoute` |
| `middleware <name>` | `app/middleware/<name>.ts` | `defineMiddleware` |
| `model <name>` | `app/models/<name>.ts` | `defineModel` |
| `migration [name]` | `app/db/migrations/NNNN-<name>.sql` | the models, compared with the last migration |
| `factory <model>` | `app/db/factories/<model>.ts` | `defineFactory` |
| `seeder <model>` | `app/db/seeders/<model>.ts` | `defineSeeder` |
| `job <name>` | `app/jobs/<name>.ts` | `defineJob` |
| `event <name>` | `app/events/<name>.ts` | `defineEvent` |
| `listener <name> --event <event>` | `app/listeners/<name>.ts` | `defineListener` |
| `notification <name>` | `app/notifications/<name>.ts` | `defineNotification` |
| `email <Name>` | `app/emails/<Name>.whip` | an email template |
| `policy <name>` | `app/policies/<name>.ts` | `definePolicy` |
| `task <name>` | `app/tasks/<name>.ts` | `defineTask` |
| `module <name>` | `modules/<name>.ts` | `defineModule` |
| `test <name>` | `test/<name>.test.ts` | `createTestApp` |

### Generators from modules

A module adds kinds with the `make:generators` hook. `files` returns the files to write, or a message when the name does not fit; `next` returns the hint printed after:

::Snippet(file="framework/module-generator.ts")

Paths must be relative to the project and stay inside it; anything else is refused before a file is written.

## Options

| Option | Meaning |
| --- | --- |
| `--force` | Replace files that exist. |
| `--root <dir>` | The project folder. Default: the current folder. |
| `--event <name>` | The event a listener reacts to. |
| `--<name> <value>` | Passed to a module's generator as `options.<name>`; a flag alone is `true`. |

## Limits

- Names start with a letter and use letters, digits, `-`, `_` and spaces, at most 64 characters. Path parts of pages and server routes are lower-case.
- Plurals are made by simple English rules (`post` to `posts`, `category` to `categories`). Rename the table in the model when the rule is wrong.
- A policy and a listener are registered when their file is imported: listeners load at startup, a policy must be imported once, for example from `app/server.ts`.

