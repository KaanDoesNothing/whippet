---
title: Admin dashboard tour
description: "A guided tour of the admin example: sign-in without JavaScript, two roles, live tables with search, sorting and paging, an edit dialog, concurrent order changes, and the browser tests behind each claim."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

The admin example is the acceptance test of the language: a small store back office with invented data, an in-memory SQLite database and two roles. Every file on this page is the real one from `examples/admin`, shown as it is in the repository.

It covers sign-in, an overview with a chart and an activity feed, users with search, a role filter, sorting, paging, add, edit and delete, orders with status changes, and store settings.

::Callout(title="An experiment" tone="warning")
  Whippet is an experiment, made to see what AI can do, and has had no security review. The admin example still needs login rate limiting, invitations or password setup for new users, and cleanup of expired sessions before anything like it holds real data.

## Run it

```bash
ADMIN_PASSWORD=choose-one WHIPPET_SECRET="$(openssl rand -hex 32)" bun examples/admin/server.ts
```

Sign in as `admin@example.com` with the password you chose. The 34 staff users in the seed have no password, so only the admin can sign in until you give one a password.

## The server

One Elysia app. The Whippet plugin gets the secret, a `context` function that turns the session cookie into the current user, and an `identity` that binds every signed snapshot to that user, so a snapshot copied from one account is refused in another.

::Snippet(file="examples/admin/server.ts")

- `declare module "whippet-lang"` adds `user` to `Context`, so `ctx.user` is typed in every `@server` block.
- Each admin page renders its view inside `AdminLayout` and passes the user. `requireUser` in a route throws a redirect, which becomes a 303 to the login page.
- Sign-in is a plain form post. A wrong email or password renders the same page with status 401 and one message.

## Sessions and roles

Sessions live in the database as hashes of their tokens. `requireUser` and `requireRole` are ordinary functions that throw `redirect()`:

::Snippet(file="examples/admin/auth.ts")

A component's `guard` runs before the first render and **before every action**. The users page starts with `guard requireRole(ctx, "admin")`, so:

- a staff member who opens `/admin/users` is sent to the overview;
- an admin whose role is removed, or whose session is deleted, is sent away on their very next click, and the action never runs;
- an action posted by hand, with a snapshot copied from an admin's page, is refused before the guard even runs, because the snapshot belongs to another identity.

## The layout

The layout holds the page shell, the main menu and the toast. Its state is `@client` state: opening the menu or dismissing a toast never asks the server.

::Snippet(file="examples/admin/views/AdminLayout.whip")

- `on:toast.window` listens for the `toast` event that actions send with `dispatch("toast", { message })`.
- The menu is a real button with `aria-expanded` and `aria-controls`. Below 720 pixels the navigation is hidden until it is opened.
- Links for admin-only pages are left out for staff, but hiding a link is not the protection: the guards are.

## Signing in without JavaScript

The login page has no `@server` and no `@client`. It is HTML with a form, so it works with JavaScript turned off:

::Snippet(file="examples/admin/views/Login.whip")

## The overview

Loads run before every render, after the action. So an action with an empty body is a refresh:

::Snippet(file="examples/admin/views/Dashboard.whip")

The chart is plain HTML and CSS, with the numbers in a table under "Show as table":

::Snippet(file="examples/admin/views/components/ColumnChart.whip")

::Callout(title="A known problem in the chart" tone="note")
  Each column puts `aria-label` on a `div` without a role, which ARIA does not allow, so some screen readers do not announce it. The brief's files are kept as written; decision 0324 proposes `role="img"`. The table under the chart carries the same numbers for everyone.

## Users

The biggest view. Read it with three ideas in mind.

::Snippet(file="examples/admin/views/Users.whip")

**What the browser may change.** `q`, `role` and `form` have `t` schemas, so a field may bind them. `sort`, `descending` and `page` have plain types: only actions change them, and `sortBy` checks its argument with `t.UnionEnum`. Even for `form`, the browser may only send the paths a `bind:` writes: `form.name`, `form.email` and `form.role`. `form.id` is in the schema because the server sets it in `edit(id)`, and a request that tries to set it is refused, so the id in the edit form cannot be changed from the browser.

**What the server checks itself.** A signed snapshot can be replayed until it expires, so `save` validates every field, checks that the email is free, and refuses to remove your own admin role. `remove` refuses to delete your own account. `fail()` puts each message beside its field (`errors.name`, `errors.email`, `errors.role`), and what was typed stays in the fields.

**What happens in the browser.** The delete confirmation is `@client` state, so it shows and hides without a request; `edit(user.id)` sends only the number, never the `user` object. The search field sends its value 300 ms after typing stops, and morphing keeps focus, the cursor and anything typed while the answer was on its way. The dialog opens as a real modal: the page behind it is inert, Tab and Shift+Tab stay inside it, Escape closes it, and focus goes back to the button that opened it.

## Orders

Two people can look at the same pending order. The first one to mark it paid wins:

::Snippet(file="examples/admin/views/Orders.whip")

`moveOrder` in `db.ts` is a compare-and-set: it updates the row only if the order still has the status the page showed. When it has moved on, `fail({ list: ... })` shows "Order 12 was already changed. The list is now up to date." above the list, and the loads that run after the action bring the list up to date.

The status badge never depends on colour alone:

::Snippet(file="examples/admin/views/components/StatusBadge.whip")

## Settings

A form whose whole state is one schema-backed object, initialised from the database on the first render:

::Snippet(file="examples/admin/views/Settings.whip")

## Styles

One stylesheet. `color-scheme: light dark` and `light-dark()` give every color a dark variant that follows the system setting, and one media query turns the sidebar into a menu at phone widths:

::Snippet(file="examples/admin/admin.css")

## How it is tested

Each checklist item from the brief is a group of Playwright tests in `examples/admin/test/admin.e2e.ts`, run by `bun run e2e`. The test helper starts the unchanged `server.ts` in the test process, so a test can act as another person through the example's own `db.ts` and `auth.ts`: delete a session, remove a role, or check that a refused request changed nothing.

::Snippet(file="examples/admin/test/server.ts")

| Checklist item | What the tests do |
| --- | --- |
| Sign-in works without JavaScript; wrong details show one generic error | Sign in and out with JavaScript off; a wrong password, an unknown email and a user without a password all give 401 and the same single message |
| Staff cannot open Users or Settings, or call their actions | Staff are redirected; actions posted with an admin's snapshot, a rewritten snapshot or their own snapshot are refused |
| Losing a session or role takes effect on the next action | Delete the session, remove the role or delete the account, then click: nothing changes and the browser leaves the page |
| Search keeps focus and text on a slow connection | Every action held 700 ms while typing goes on; text, focus and cursor stay, and the rows end up right |
| Sorting, filters and paging combine | After each step the rows and pager are compared with `listUsers` from `db.ts` |
| The dialog traps focus, closes with Escape and returns focus | Tab and Shift+Tab twelve times each, Escape and Cancel, focus back on the opener |
| Invalid input shows errors beside each field | Each error under its field, the text kept, nothing saved |
| The user id cannot be changed from the browser | Forged `form.id`, a field rewired to it, a snapshot with another id: all refused |
| Nobody can delete or demote themselves | Both refused with a message, also when called directly |
| Two people changing the same order | The second sees the message and the order moved once |
| Every page at 360 px, by keyboard and in dark mode | axe in both colour schemes, no sideways scroll, Tab reaches every control |
