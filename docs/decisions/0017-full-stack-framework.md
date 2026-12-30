# 0017: One framework for everything: Laravel, Nuxt, Meteor and Sails as references

**Status:** accepted, 2026-12-30. The user set the goal: Whippet should be "one big framework for everything", like
Laravel and Nuxt, taking inspiration from Meteor and Sails too. Decision 0013 covered Nuxt parity; this covers the
back-end half that Laravel, Sails and Meteor are known for. Each item is built in Whippet's own style
(`docs/conventions.md`), with decision records, tests and docs, and nothing is published or deployed.

## What each reference contributes

| From    | Feature                                                                                                                                                                                                                                           |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Laravel | Models with migrations, seeders and factories; authorization gates and policies; queues and jobs; events and listeners; notifications over mail, database and push; `whippet make:*` generators and a console; logging channels; maintenance mode |
| Sails   | Blueprint REST APIs generated from models, guarded by policies                                                                                                                                                                                    |
| Meteor  | Live queries: components that stay in sync with data as it changes; a complete accounts system                                                                                                                                                    |
| Nuxt    | Already covered by 0013 to 0016                                                                                                                                                                                                                   |

## Plan

1. **Data layer** (`whippet-lang/data`): `defineModel` with a `t` schema, relations, a typed query builder kept
   thin over SQL, SQLite (`bun:sqlite`) and Postgres (`Bun.sql`), migrations generated from model changes,
   seeders and factories. Builds on `whippet-lang/db` (0450s).
2. **Auth system:** accounts (sign-up, sign-in, sign-out, password reset, email verification, remember me) with
   ready pages that can be overridden; authorization gates and policies checked in guards, actions, API routes
   and blueprints; personal API tokens.
3. **Blueprints:** opt-in REST endpoints per model (list with filters and paging, show, create, update, delete),
   validated by the model schema and guarded by policies.
4. **Background work:** queues and jobs (storage or SQLite or Redis backed, retries with backoff, delays,
   failures table), events and listeners, notifications (mail, database, push channels).
5. **Live queries:** a `@server` line that subscribes a component to a model query, re-rendered when matching rows
   change (model events published through the real-time hub, 0420s), with authorization re-checked.
6. **Developer tools:** `whippet make:page|component|model|migration|job|policy|...` generators producing code that
   follows the conventions, `whippet console` (a REPL with the app loaded), logging channels, maintenance mode.
