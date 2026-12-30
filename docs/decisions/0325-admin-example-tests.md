# 0325: Running and testing the admin example

**Status:** accepted, 2026-12-30. Milestone 7 (the brief's milestone 5).

**Running it.** The brief's files run as written (`server.ts`, `auth.ts`, `db.ts`, `format.ts`, `views/**`):
`ADMIN_PASSWORD=… WHIPPET_SECRET=… bun examples/admin/server.ts`, with `bunfig.toml` preloading the `.whip`
loader. Our own files are `admin.css`, `package.json`, `bunfig.toml`, `preload.ts`, `tsconfig.json` and `test/`.

**In-process server.** `test/server.ts` sets `ADMIN_PASSWORD`, `WHIPPET_SECRET` and `PORT` (a free port found by
binding port 0) and imports `server.ts`, which listens when imported and exports only its type. The root
`bunfig.toml` test preload compiles the views. Because the server shares the test process and the in-memory
database (`db.ts` without `DATABASE_PATH`), the tests use the example's own modules to act as another person or an
operator would: give a seeded staff user a password and sign them in with `auth.ts`'s `signIn` (staff have no
password in the seed), delete sessions, change roles, delete an account, and read the database to check that a
refused request changed nothing. Each test makes its own users with unique emails, so tests do not depend on each
other's changes to the seed. The server is never stopped: `bun test` ends the process.

**The checklist** (`test/admin.e2e.ts`, Chromium, in `bun run e2e`), one `describe` per item:

1. Sign-in and sign-out with `javaScriptEnabled: false`; a wrong password, an unknown email and a user without a
   password each give status 401, one `role="alert"` with the same text, and no cookie.
2. Staff get the overview for `/admin/users` and `/admin/settings` and see neither link. Forged requests from a
   staff page with snapshots an admin's page issued (`remove`, `create`, `edit`, `save`, Settings `save`) are 403
   (identity, 0181); the staff member's own Orders snapshot has no `remove` (400); a snapshot rewritten to name the
   Users component fails its signature (400); an admin snapshot replayed after the role was removed is turned
   into a redirect by the guard. Nothing changes in the database.
3. Deleting the session, removing the admin role and deleting the account each take effect on the very next
   click: a confirmed delete or a settings save goes to `/login` or `/admin` and changes nothing.
4. Search with every action request held 700 ms: typing on while an answer is in flight keeps the text, focus and
   caret, and the rows end up as `listUsers` returns them; the role filter is kept across a search answer.
5. Role, sort column and direction, search and page combine, checked after each step against `listUsers` from
   `db.ts`, with `aria-sort`; the pager stops at both ends; the orders filter and pager combine.
6. Edit and Add dialogs: focus starts in Name, twelve Tabs and twelve Shift+Tabs stay inside (0323), the dialog is
   `:modal`, Escape and Cancel close it and focus returns to the button that opened it.
7. Errors beside each field with the text kept, for the user dialog and Settings (0322).
8. `form.id` cannot be changed: forged bindings, a field rewired in the page, and a rewritten snapshot (0320).
9. Deleting yourself shows the alert (also when called directly); demoting yourself is an error beside Role;
   another admin can be demoted and deleted, and the dialog shows their current role (0321).
10. Two people mark the same pending order paid: the first gets the toast, the second the alert "Order N was
    already changed. The list is now up to date.", and the order moved once.
11. Every page (login, overview, users, orders, settings) at 360 × 740 in light and dark: the page background of
    that scheme is applied, axe finds no WCAG 2.2 AA problem (except 0324), nothing scrolls sideways, and Tab
    reaches every visible enabled control; the menu opens from the keyboard and its links are reachable. The
    dialog with errors, an alert and a toast are checked the same way, and the chart's columns and table work from
    the keyboard.

`admin.css` needed no change: it already follows `prefers-color-scheme` through `color-scheme: light dark` and
`light-dark()`, and passes these checks.

No new dependencies.
