---
title: Create a project
description: "create-whippet: the minimal, content and app templates, the questions it asks and its flags."
imports:
  Callout: ../../components/Callout.whip
  Snippet: ../../components/Snippet.whip
---

::Callout(title="Not published yet" tone="warning")
  Whippet is an experiment, built out of curiosity to see what AI can do. Neither `whippet-lang` nor `create-whippet` is on npm, so for now the starter runs from a checkout of the repository with `--local`, as shown below.

`create-whippet` writes a new project from a template, fills in its name, writes a random secret into `.env`, installs the dependencies and tells you what to run next. Once the packages are published, this is all it takes:

::Snippet(file="create/create.sh")

Until then, run the starter from a checkout and point the new project at the checkout's `whippet-lang`:

::Snippet(file="create/local.sh")

Open `http://localhost:3000`. Every saved change rebuilds the app and reloads the page.

## Questions and flags

In a terminal, the starter asks for the folder, the template, Tailwind CSS, installing and git. Each question has a flag, and in a script, where there is no terminal, nothing is asked: the folder must be given and everything else takes its default.

::Snippet(file="create/flags.sh")

| Flag | Default | What it does |
| --- | --- | --- |
| `--template`, `-t` | `minimal` | `minimal`, `content` or `app`: see below. |
| `--tailwind` | no | Adds Tailwind CSS: the three packages it needs, and `tailwind: true` in the config. See [styles](/guides/styles). |
| `--no-install` | installs | Skips `bun install`. |
| `--git` | no | Creates a git repository with a first commit. `.env` is ignored, so the secret is never committed. |
| `--local <path>` | the registry | Depends on a checkout's `packages/whippet` instead of the published package. Run `bun install` again after the checkout changes. |
| `--yes`, `-y` | asks | Asks nothing and uses the defaults. |

The folder must be new or empty. `.` creates the project in the current folder.

## The templates

### minimal

One page and a layout: the smallest project that runs. Add a file under `app/pages` to add a page.

::Snippet(file="create/minimal.txt")

### content

A content site: a Markdown page, a blog collection with a frontmatter schema, and prerendering, so `bun run build` also writes every page as static HTML under `dist/public`. Pair it with `--tailwind` to style it with utility classes.

::Snippet(file="create/content.txt")

Read [Markdown and content](/guides/markdown) and [prerendering](/guides/prerendering) next.

### app

Accounts and a protected page: the ready-made sign-up, sign-in, password reset and settings pages of [accounts](/guides/accounts), which work without JavaScript, users and sessions stored in SQLite, so signing out ends a session at once, and a notes page with a form, only for signed-in visitors. The notes table is a model with its first migration.

::Snippet(file="create/app.txt")

Read [accounts](/guides/accounts), [models](/guides/models) and [testing](/guides/testing) next.

## What every project has

- **Scripts:** `bun run dev`, `build`, `start` and `check`, which run the [whippet command](/reference/cli).
- **A secret in .env:** 32 random bytes in `WHIPPET_SECRET`. Bun loads `.env` by itself, and `.gitignore` keeps it out of the repository. A deployment sets the variable in its environment instead; see [deploying](/guides/deploying).
- **Strict TypeScript:** `bun run check` type-checks every `.whip` and `.ts` file.
- **A README** that says what the project is, and that Whippet is an experiment.

To have Vite make the browser scripts, add `vite: true` to `whippet.config.ts`; see [Vite](/guides/vite).
