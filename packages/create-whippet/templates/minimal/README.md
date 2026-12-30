# %APP_NAME%

A [Whippet](https://github.com/KaanDoesNothing/whippet) project. Whippet is an experiment, built out of curiosity
to see what AI can do: not published, not stable, not for production.

```bash
bun run dev      # serve on http://localhost:3000 and reload on change
bun run check    # type-check every .whip and .ts file
bun run build    # bundle into dist/
bun run start    # serve the build
```

- `app/pages/` holds the pages: `index.whip` is `/`, `about.whip` would be `/about`.
- `app/pages/_layout.whip` wraps every page.
- `.env` holds `WHIPPET_SECRET`. It is ignored by git; keep it out of the repository.
