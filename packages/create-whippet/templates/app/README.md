# %APP_NAME%

An app built with [Whippet](https://github.com/KaanDoesNothing/whippet): sign up, sign in and keep notes, stored in
SQLite. Whippet is an experiment, built out of curiosity to see what AI can do: not published, not stable, not for
production.

```bash
bun run dev      # serve on http://localhost:3000 and reload on change
bun run check    # type-check every .whip and .ts file
bun run test     # the tests in test/, with the app in memory
bun run build    # bundle into dist/
bun run start    # serve the build
```

- `app/pages/` holds the pages. `notes.whip` is only for signed-in visitors (`requireUser`).
- Accounts come ready made (`accounts` in `whippet.config.ts`): sign up at `/signup`, sign in at `/login`, password
  reset, email confirmation, remember me, settings at `/auth/settings` and API tokens. Put your own
  `app/pages/login.whip` next to the others to replace a page.
- `app/server.ts` handles the notes form.
- `app/models.ts` describes the tables with `defineModel`; `app/db.ts` opens `app.sqlite` (or `DATABASE_PATH`),
  binds the models with `defineData` (`db.notes.where({ userId }).all()`) and applies the migrations in
  `app/db/migrations`. After changing a model, `bunx whippet make:migration` writes the next migration;
  `bunx whippet db status` lists them. Sessions are
  stored there too, through `sqliteSessionStore` in `whippet.config.ts`, so signing out ends a session at once.
- `test/pages.test.ts` runs the whole app in memory with `whippet-lang/test`. `bunfig.toml` preloads `preload.ts`,
  which lets `bun test` import `.whip` files, and `test/setup.ts`, which keeps the database in memory.
- `.env` holds `WHIPPET_SECRET`. It is ignored by git; keep it out of the repository.
