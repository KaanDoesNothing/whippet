---
title: Seeders and factories
description: "defineFactory builds rows from a seeded fake data helper; defineSeeder and whippet db seed fill a database; testData gives each test an empty one."
imports:
  Snippet: ../../../components/Snippet.whip
---

A factory describes how to make a valid row of a model from fake names, emails, words, numbers and dates. Use it in `app/db/seed.ts` to fill a development database with `whippet db seed`, and in tests with `testData`, a fresh in-memory database whose tables come from the models.

::Snippet(file="framework/data-factories.ts")

## How it works

- **`defineFactory(model, (fake, index) => values)`** gives `make`, `makeMany`, `create(db)` and `createMany(db, count)`. Overrides replace some values: `userFactory.create(db, { name: "Ada" })`. `create` inserts through `db.table(model)`, so model events run as for any insert.
- **The fake helper** has `name`, `firstName`, `lastName`, `email` (unique, under `example.com`), `word`, `words`, `sentence`, `paragraph`, `int`, `float`, `bool`, `pick`, `date`, `uuid` and `sequence`. It is seeded: the same seed gives the same rows every run, so a failing test fails the same way twice.
- **Seeding.** `whippet db seed` loads `app/db.ts` (a `defineData` default export) and runs the default export of `app/db/seed.ts`, made with `defineSeeder`.
- **Tests.** `testData({ users, posts })` from `whippet-lang/test` creates the tables in memory straight from the models: no migrations, no files, nothing shared between tests.

::Snippet(file="framework/data-test.ts")

## Options

| Option of `defineFactory` | Type     | Default | Example        |
| ------------------------- | -------- | ------- | -------------- |
| `seed`                    | `number` | `1`     | `{ seed: 42 }` |

`createFake(seed)` from `whippet-lang/data` gives the same helper on its own.

## Limits

- The fake data is English names and plain words: enough for development, not for testing other scripts.
- A factory does not create related rows by itself; pass the key, as the seeder above does with `{ userId: person.id }`.
