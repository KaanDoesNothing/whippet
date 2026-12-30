# 0221: The starter templates are real, checked files

**Status:** accepted, 2026-12-30. The three templates of [0004](0004-full-framework-scope.md); the app template
uses `sqliteStore` as decision 1 of [0006](0006-sessions-and-auth.md) says.

## Real files, checked in place

Each template is a folder, `packages/create-whippet/templates/<name>/`, holding exactly the project a user gets.
No template strings inside TypeScript: the files are formatted by `whippet fmt` and Prettier, linted by the root
ESLint config (`.ts` through each template's own `tsconfig.json`, `.whip` through `eslint-plugin-whippet`), and
type-checked by `tsc -p` and `whippet check`. Inside the workspace, `whippet-lang` and `elysia` resolve from
`packages/create-whippet/node_modules` (its dev dependencies), so a template type-checks where it lies. Each has
its own `tsconfig.json` (which users get too) and is not part of the root TypeScript project, because the app
template augments `Session`, which must not leak into other packages.

The generator changes as little as possible, in ways a test can pin down:

- `%APP_NAME%` in text files (`.whip`, `.md`, `.ts`, `.json`, ...) becomes the package name. The marker is plain
  text in every language involved, and the package name never contains `{ } " ' < > \`, so the substitution
  cannot break a template, a string literal or an attribute.
- `_gitignore` becomes `.gitignore`: npm drops `.gitignore` files from packages, and a real `.gitignore` inside
  the repository would also apply to the repository.
- `package.json`: `name`, the `whippet-lang` dependency for `--local` (0222) and the Tailwind packages.
- `--tailwind` turns the config's one `tailwind: false,` line into `tailwind: true,` and adds `tailwindcss`,
  `@tailwindcss/postcss` and `postcss` (the optional peers of 0154). Every template has the line, so Tailwind works
  with all three; the templates' own CSS is plain `@style global` and keeps working on top of Tailwind's reset.
- `.env` is written (0223). Nothing left by checking a template in place (`node_modules`, `dist`, `.whippet`,
  `.env`, `*.sqlite`) is copied.

## What each template holds

- **minimal:** `app/pages/_layout.whip` (document, `@whippetHead`, the `page` prop's title) and
  `app/pages/index.whip`.
- **content:** a layout with navigation and the description from frontmatter, an `index.whip` with an `@markdown`
  block and the latest posts, `about.md` as a Markdown page, `blog/index.whip` and `blog/[slug].whip` over a
  `blog` collection in `app/content/blog` (two posts), the frontmatter schema and `ContentCollections`
  augmentation in `app/blog.ts`, and `prerender` in the config with `routes` from the collection. `bun run build`
  is `whippet build --prerender`, so `dist/public` is a static site.
- **app:** sign-up and sign-in forms, a guarded `notes.whip` (`requireSession` in `@route`) with a form to add a
  note, `app/server.ts` (`defineServer`, decision 0130) handling the four posts with post-redirect-get, a rate
  limit on sign-in as in 0132, and `app/db.ts` (bun:sqlite: users, notes, and through `sqliteStore` the sessions).
  Unlike `examples/site` it has no demo password: visitors create their own account, so nothing shared is
  shipped. The database is `DATABASE_PATH` or `app.sqlite` in the working folder, ignored by git.

Each has a README that says plainly that Whippet is an experiment.

## A lint false positive, worked around

`whippet/no-unused-state` reports `load title` in a page that does not read `title` itself, but decision 0161
makes the router read it for the layouts' `page.title`. The templates read it too (`h1 {title}`), which also
avoids writing the heading twice. The rule should exempt `title` in files under `pages/`; that is the lint rules'
owner's call and is raised in the report rather than changed here.
