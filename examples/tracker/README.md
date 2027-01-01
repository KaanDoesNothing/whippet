# Tracker

A multi-user issue tracker built with [Whippet](https://github.com/KaanDoesNothing/whippet), as an app author would
build it, to find what is missing or awkward in Whippet (decision 0025). **Whippet is an experiment, built out of
curiosity to see what AI can do: not published, not stable, not for production.** Every person, team and issue here is
invented.

What it uses:

- **Accounts** (`app/accounts.ts`): sign-up with required email confirmation, sign-in, password reset and settings,
  from the built-in pages at `/signup`, `/login` and `/auth/...`. Emails stay in the dev mailer (DevTools, Emails).
- **Teams and roles** (`app/teams.ts`, `app/policies.ts`): owners manage members and projects, members work on issues,
  viewers read and comment. Every action, page and API request checks a policy; the policies load the roles from the
  members table once per request (`load`), so the rules stay synchronous and templates call `can()`.
- **Projects and issues** (`app/issues.ts`): numbered issues (`WEB-12`), labels, assignees, priorities, Markdown
  descriptions and comments rendered with `renderMarkdown`, files on comments (`app/uploads.ts`, served by
  `app/api/files/[id].ts`), search, filters and pages.
- **Live**: `IssueEditor` and `CommentThread` listen to `issue:<id>`, `IssueList` to `project:<id>`, so two browsers see
  each other's changes. Closing an issue shows at once (optimistic); deleting a comment waits behind an Undo toast.
- **Background**: assigning or mentioning (`@ada`) queues `app/jobs/notify-people.ts`, which sends
  `app/notifications/issue-activity.ts` by email, into the inbox and to open pages. `app/tasks/digest.ts` emails each
  person their open issues on Mondays.
- **Dashboard** (`/dashboard`): quick counts at once, slow aggregates streamed with `defer` and `@await`, all stopped
  through `ctx.signal` when the visitor leaves.
- **UI**: the shadcn/ui port (dialogs, dropdown menus with submenus, the command menu on Ctrl+K, toasts), dark mode,
  English and German, keyboard shortcuts (`/` search, `c` new issue, `?` help).
- **Data**: models in `app/models.ts`, migrations written by `whippet make:migration`, factories and a seeder, SQLite by
  default. `/api/issues` is a blueprint API (list, show, update) for API tokens.

## Run it

```bash
bun install                      # at the repository root
cd examples/tracker
bunx whippet db seed             # Ada (owner), Grace (member), Linus (viewer); password "correct horse battery"
bun run dev                      # http://localhost:3000
```

`WHIPPET_SECRET` comes from `.env` (see `.env.example`). `TRACKER_DATABASE_PATH` moves the SQLite file (default
`data/tracker.sqlite`).

## Production

```bash
bun run build                    # whippet build
bun run start                    # whippet start --workers 2
```

- `health: true` answers `/_whippet/health`, `/_whippet/health/live` and `/_whippet/health/ready`.
- The security headers include a Content Security Policy without `unsafe-eval` or inline scripts.
- With `REDIS_URL` set, live updates reach every worker and machine through Redis (`realtime.broker`), and jobs use a
  Redis queue; without it, jobs use SQLite and live updates stay in one process.
- With a `postgres://` `DATABASE_URL`, the models' tables live in Postgres (migrations in `app/db/postgres`).
  So do the accounts and sessions (`postgresAccountStore`, `postgresSessionStore`); notifications stay in the
  SQLite file.
- `WHIPPET_EMAIL_TRANSPORT` (such as `smtp://...`) and `SITE_URL` are needed to send real email.

## Tests

```bash
bun test ./examples/tracker/test/policies.test.ts ./examples/tracker/test/issues.test.ts
bun test ./examples/tracker/test/tracker.e2e.ts                           # Chromium
WHIPPET_E2E_BROWSER=firefox bun test ./examples/tracker/test/tracker.e2e.ts
WHIPPET_E2E_BROWSER=webkit bun test ./examples/tracker/test/tracker.e2e.ts
```

What building it found is recorded in `docs/decisions/0870-dogfooding-findings.md`.
