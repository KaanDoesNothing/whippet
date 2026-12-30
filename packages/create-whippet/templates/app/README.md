# %APP_NAME%

An app built with [Whippet](https://github.com/KaanDoesNothing/whippet): sign up, sign in and keep notes, stored in
SQLite. Whippet is an experiment, built out of curiosity to see what AI can do: not published, not stable, not for
production.

```bash
bun run dev      # serve on http://localhost:3000 and reload on change
bun run check    # type-check every .whip and .ts file
bun run build    # bundle into dist/
bun run start    # serve the build
```

- `app/pages/` holds the pages. `notes.whip` is only for signed-in visitors (`requireSession`).
- `app/server.ts` handles the forms: sign up, sign in, sign out and new notes.
- `app/db.ts` opens `app.sqlite` (or `DATABASE_PATH`) and creates the tables. Sessions are stored there too,
  through `sqliteStore` in `whippet.config.ts`, so signing out ends a session at once.
- `.env` holds `WHIPPET_SECRET`. It is ignored by git; keep it out of the repository.
