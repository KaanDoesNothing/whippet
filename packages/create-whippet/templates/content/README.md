# %APP_NAME%

A content site built with [Whippet](https://github.com/KaanDoesNothing/whippet). Whippet is an experiment, built out
of curiosity to see what AI can do: not published, not stable, not for production.

```bash
bun run dev      # serve on http://localhost:3000 and reload on change
bun run check    # type-check every .whip and .ts file
bun run build    # bundle into dist/ and prerender every page to dist/public
bun run start    # serve the build
```

- `app/pages/` holds the pages, as `.whip` or `.md` files. `_layout.whip` wraps every page.
- `app/content/blog/` holds the posts. Their frontmatter is checked against `app/blog.ts`.
- `whippet.config.ts` configures the blog collection and prerendering.
- After `bun run build`, `dist/public` is a complete static site that any static host can serve.
- `.env` holds `WHIPPET_SECRET`. It is ignored by git; keep it out of the repository.
