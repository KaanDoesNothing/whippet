
# Whippet: project brief for Claude Code

Build **Whippet**, an indentation-based template language with live, server-driven components. It ships as an **Elysia plugin** and is designed for **Bun first**. Think Pug's readability, Livewire's server state and Alpine's instant interactions, in one typed syntax.

- **npm package:** `whippet-lang` (plain `whippet` is taken; `whippet-lang` and `create-whippet` were free when this was written, so check again before publishing)
- **File extension:** `.whip`
- **Tagline:** Lean templates. Live by default.
- **Status:** design only. No compiler exists yet, and the `.whip` examples have never been compiled.

## How to work on this

1. Read this whole brief, including the admin example at the end, before writing code.
2. Write a `CLAUDE.md` with the commands, layout and rules below, then a short plan for milestone 1.
3. Build **one milestone at a time**. Each ends with its acceptance checks passing. Show the results, then stop for review before the next one.
4. Check current Bun, Elysia, Alpine and ESLint documentation instead of relying on memory. Their APIs change.
5. If the language design turns out to be ambiguous or wrong, say so and propose a fix. Record each decision in `docs/decisions/`. Never quietly change the syntax to make a test pass.
6. Do not publish packages or deploy anything without asking.

## Goals and limits

**Goals**

- A complete interactive page, such as the admin dashboard below, without writing client JavaScript or an API.
- Compile-time errors that point at the exact line and column of the `.whip` file.
- Secure defaults: escaped output, signed state, validated input.
- Plain, fast HTML from the server. Pages without live features ship no JavaScript.

**Not in version 1**

- Node, Deno, Express or other adapters
- Client-side routing or offline support
- Live components nested inside live components (a compile or render error)
- File uploads, WebSocket or SSE push, and async template blocks

## Technical choices

| Area | Choice |
|---|---|
| Runtime | Bun 1.5.0 or later (the brief said 1.4.5; only 1.5.0 is tested, decision 0905) |
| HTTP | Elysia 1.4 |
| Validation | Elysia's `t` schemas, at runtime and for types |
| Parsing embedded TypeScript | `oxc-parser`, behind one small internal module |
| Browser runtime, first version | Alpine 3 with `@alpinejs/morph` |
| Tests | `bun test`, plus Playwright for the browser |
| Lint and format | ESLint 10 flat config, `typescript-eslint`, Prettier |
| Docs | VitePress |

**Version trap:** `typescript-eslint` 8.79 accepts TypeScript `>=4.8.4 <6.1.0`, while the newest TypeScript is 7.1. Pin a TypeScript version inside that range until support arrives.

Alpine is an implementation detail. No template, error message or public API may expose it, so that it can be replaced later. Its standard build evaluates expressions at runtime and needs `unsafe-eval` under a Content Security Policy. Document that limit honestly; removing it is milestone 7.

## Repository layout

```text
packages/
  whippet/                  published as whippet-lang
    src/compiler/           lexer, parser, analysis, code generation
    src/server/             rendering, escaping, snapshots, actions
    src/client/             browser runtime
    src/elysia.ts           Elysia plugin       -> whippet-lang/elysia
    src/bun.ts              Bun loader/bundler  -> whippet-lang/bun
    src/cli.ts              whippet check | fmt | build
  eslint-plugin-whippet/    parser, rules, recommended config
  prettier-plugin-whippet/  formatter, used by `whippet fmt`
  create-whippet/           project starter
  vscode-whippet/           highlighting, diagnostics
apps/docs/                  documentation site
examples/todo/              smallest live app
examples/admin/             the full example at the end of this brief
```

Use Bun workspaces. The compiler must be pure: source text in, code and diagnostics out, with no file access or global state.

## The language

### File structure

One file is one component, named after the file. Sections come in this order, and all are optional:

1. `@import`: standard ES import syntax, including `import type`
2. `@props`: typed inputs with optional defaults
3. `@server`: makes the component **live**
4. `@client`: browser-only state
5. Markup

Indentation is two spaces; tabs are an error. Lines starting with `//` are comments and are not output. An expression or parameter list continues over several lines until its brackets close.

### Markup

| Syntax | Meaning |
|---|---|
| `h2 Hello` | Element with text |
| `.card`, `#main` | Class and id; the default element is `div` |
| `Card(user={user})` | Component, because it is capitalized |
| `a(href="/x" title={t})` | Attributes, separated by spaces, no commas |
| `(title="Hi {name}")` | Interpolation inside a quoted attribute |
| `({title})` | Shorthand for `title={title}` |
| `({...attrs})` | Spread |
| `(.active={on})` | Conditional class |
| `(style:height={h})` | One style property |
| `{expr}` | Escaped expression |
| `\{` | Literal brace |
| `\| text` | Text line (written as a plain pipe) |
| `p.` followed by an indented block | Text block |
| `@html expr` | Raw, unescaped output |

The opening parenthesis must touch the element name. `p (note)` is a paragraph with text, and `p(note)` has an attribute. Literal HTML written in template text passes through unchanged; values never do.

**Attribute values:** `null`, `undefined` and `false` omit the attribute and `true` writes it bare. `aria-*` and `data-*` are the exception: they write `"true"` and `"false"`, and only `null` or `undefined` omits them.

**Whitespace:** line breaks between sibling elements produce no whitespace. Adjacent text lines are joined by one space.

### Control flow

- `@if`, `@else if`, `@else`
- `@for item, index in items key item.id`, with an optional `@empty` branch. A key is required in live components.
- `@match value`, `@case`, `@default`. A missing case of a union type is a type error.
- `@let name = expr`

These run on the server only. Using client state in them is a compile error that suggests `show={...}`.

### Composition

- `@children` outputs the default content.
- `@slot name` inside a component call provides named content; `@render name` outputs it.
- `@doctype` writes the doctype, and `@whippetHead` writes the runtime script tag if the page needs it.
- `@component Name(props)` declares a small stateless component local to the file.

### Server state

```pug
@server
  guard requireUser(ctx)
  state draft: t.String({ maxLength: 200 }) = ""
  state page = 1
  load todos = listTodos(ctx.user!.id, page)

  action add()
    if (draft.trim() === "") return fail({ draft: "Enter a task." })
    createTodo(ctx.user!.id, draft.trim())
    draft = ""
```

| Declaration | Behavior |
|---|---|
| `guard` | Runs before the first render **and before every action**. Throw to stop. |
| `state` | Initialized once, then kept in the signed snapshot. Must be JSON-serializable. |
| `load` | Runs before every render, after the action. Never sent to the browser. |
| `action` | Callable from the browser. Every parameter needs a `t` schema. |

A `state` with a `t.` schema may be used with `bind:`. A state with a plain TypeScript type or an inferred type can only change on the server. Expressions may use `await`.

Available in `@server`: `ctx`, `t`, `fail(errors)`, `dispatch(event, detail)` and `redirect(url)`. The first `fail` value per key appears as `errors.key` in the template until the next action. `ctx` comes from the plugin's `context` option, and its type from augmenting the `Context` interface.

### Client state

`@client` holds `state` values that exist only in the browser. Their initial expression runs once on the server and is sent as JSON. A component with only `@client` is an island: it may contain live components because the server never re-renders it. Names must not leak between nested components.

- `on:event.modifier={...}` with `prevent`, `stop`, `once`, `self`, `window`, `debounce.300ms`, `throttle.300ms` and key names. `$event` is available, and several statements are separated by `;`.
- `bind:value` and `bind:checked` work on client state and on schema-backed server state. Server values are sent with the next action, not on every keystroke.
- `show={...}` toggles visibility. The server renders its correct initial state, so nothing flashes.
- `pending(action)` is true while that action runs; `pending()` covers any action of the component.
- `dialog(modal ...)` opens as a real modal on insertion, and focus returns to its opener on removal.

### How the compiler decides where code runs

This is the most important part of the design. Use a real syntax tree and scope analysis, not text matching.

1. **Event handlers** always run in the browser. An attribute or text expression runs there if it mentions client state or `pending`. Everything else runs on the server.
2. A server value used in browser code is **captured as a JSON constant** during rendering. Capture only the exact path: `edit(user.id)` sends the id, never the `user` object.
3. Calling an action from a handler sends a request. Its arguments are evaluated in the browser.
4. Compile errors: assigning server state in a handler, calling an imported function in browser code, using client state in `@server`, and binding to state without a schema.

### Elysia and Bun API

```ts
import { Elysia } from "elysia";
import { whippet } from "whippet-lang/elysia";
import Home from "./views/Home.whip";
import Layout from "./views/Layout.whip";

new Elysia()
  .use(
    whippet({
      secret: Bun.env.WHIPPET_SECRET!, // string, or an array for key rotation
      context: ({ cookie }) => ({ user: currentUser(cookie.session?.value) }),
      identity: (ctx) => ctx.user?.id.toString() ?? "guest",
      path: "/_whippet",
    }),
  )
  .get("/", ({ render, whippet }) =>
    render(Home, { name: "Ada" }, { status: 200, layout: Layout, layoutProps: { user: whippet.user } }),
  )
  .listen(3000);
```

- `render` type-checks props. `whippet` in a route is the resolved `ctx`.
- A `redirect()` thrown in a guard or a route becomes a 303 response. During an action it becomes an instruction to the browser runtime.
- `.whip` imports work through a Bun loader registered in `bunfig.toml`, and through the matching `Bun.build` plugin in production.
- Importing a live component registers it under a stable id derived from its project-relative path.
- `bun --hot` picks up template changes. Pages open in development reload.

## How a live update works

1. The server renders the component with a snapshot: component id, instance id, build id, props, state, identity, issue time and expiry.
2. An action sends the snapshot, changed bindings, action name and arguments.
3. The server checks, in this order: request origin, body size, signature, expiry, build id, identity, binding paths and schemas, action name, argument schemas, guard.
4. It runs the action, runs the loads, renders, signs a new snapshot and returns HTML, events and errors.
5. The browser morphs the DOM, keeping focus, selection, scroll position and values typed since the request was sent.

Requests from one component are queued. Return 409 for an old build and reload the page. Show a dismissible message on network failure, and never drop typed input.

## Security requirements

Write a test for each of these, and keep a threat model in the docs.

- Escape by context: text, quoted attributes, URLs, inline styles and embedded JSON each need their own handling. Block `javascript:` and other unsafe URL schemes. Reject dynamic values in `script`, `style` and inline event attributes.
- Sign snapshots with HMAC-SHA-256 and compare in constant time. Refuse to start with a secret shorter than 32 bytes.
- Snapshots are **signed, not encrypted**. Users can read them. Say so prominently.
- A valid snapshot can be **replayed** until it expires. Actions must therefore check permissions and current data themselves, as the order transition in the admin example does.
- Reject cross-site action requests by checking `Origin` and `Sec-Fetch-Site`.
- Only declared actions are callable. Test names such as `constructor` and `__proto__`.
- Limit body size, and offer a rate-limit hook.
- In production, errors return a generic message and an id. Details go to the server log.

## Quality bar

This applies to every milestone, not to a cleanup phase at the end.

- **Types:** strict TypeScript with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. No `any`, no `@ts-ignore`, and no assertion without a comment giving the reason.
- **Structure:** small modules with one purpose and few exports. Prefer plain functions and data. Add an abstraction only when a second real use exists.
- **Comments:** explain why, not what. Every public export has TSDoc with an example.
- **Errors:** each compiler error has a stable code such as `WHIP1004`, a precise location, a code frame, a suggestion where possible and its own documentation page. The parser recovers and reports several errors in one run.
- **Tests:** unit tests, snapshot tests of compiled output, type tests, security tests, and Playwright tests for focus, fast typing, overlapping actions and network failure. Fuzz the parser: it must never crash or hang.
- **Coverage:** at least 95% of lines in the compiler and server. Treat it as a floor, not a goal.
- **Performance:** add a benchmark for compile time, render throughput and browser runtime size. Record a baseline in milestone 1 and fail CI on a large regression. Publish only measured numbers.
- **Accessibility:** check examples and docs with axe, and test them with a keyboard.
- **CI:** format, lint, types, tests, build, examples and docs all run through one command, `bun run check`. No warnings allowed.
- **Dependencies:** as few as possible, each justified in a decision record.

## ESLint support

`eslint-plugin-whippet` supports flat config and needs a real parser that exposes both the template tree and the embedded TypeScript with original positions. Existing core rules should work inside expressions and actions.

```ts
// eslint.config.ts
import whippet from "eslint-plugin-whippet";

export default [...whippet.configs.recommended];
```

Compiler-proved identifiers, such as state used only in markup, must not be reported as unused.

| Rule | Recommended | Fix | Reports |
|---|---|---|---|
| `no-raw-html` | error | no | `@html` without an explaining comment |
| `require-guard` | warn | no | Actions in a component without `guard` |
| `no-sensitive-state` | error | no | State or props named like a password, token or secret |
| `no-unused-state` | error | no | State, loads or actions never used |
| `no-large-state` | warn | suggestion | Query results in `state` that should be `load` |
| `valid-key` | error | no | Loop index used as a key |
| `no-duplicate-attributes` | error | yes | The same attribute written twice |
| `button-has-type` | error | suggestion | A `button` without a `type` |
| `img-has-alt` | error | no | An `img` without `alt` |
| `label-has-control` | error | no | A `label` without a control |
| `prefer-class-shorthand` | off | yes | `class="card"` instead of `.card` |

Every rule has valid and invalid tests and a documentation page. Formatting belongs to Prettier, not ESLint. Type-aware checks belong to `whippet check`, which generates TypeScript with source maps and reports errors at their `.whip` location.

The repository itself uses `typescript-eslint`'s `strictTypeChecked` and `stylisticTypeChecked` configs.

## Documentation

Documentation is a product feature. A milestone is not finished until its pages are. The site needs search, dark mode, copy buttons, `.whip` highlighting and an edit link on each page.

1. **Start:** what it is and when *not* to use it, installation, a ten-minute tutorial that ends with a working live todo list
2. **Guides:** components and slots, state and loads, forms and validation, sign-in and permissions, tables with search and paging, modals and toasts, styling, testing, deployment, Content Security Policy
3. **Reference:** every language construct with its syntax, behavior, compiled result, edge cases and errors; the full plugin API; CLI; ESLint rules; configuration
4. **Concepts:** an interactive walkthrough of one click from browser to server and back, where code runs, the snapshot, the security model
5. **Errors:** one page per code with a failing example, the reason and the fix
6. **Playground:** edit a template and see its HTML, syntax tree and generated code
7. **Coming from:** Pug, Livewire, Vue and htmx, with fair comparisons
8. **Cookbook:** complete recipes, plus a guided tour through the admin example
9. **Contributing:** architecture, how to add a syntax feature, decision records

Rules for documentation:

- Every code sample is compiled and tested in CI. Samples of errors are checked against the real message.
- API reference is generated from TSDoc, and rule tables from rule metadata.
- Write in short, plain sentences. Show an example first, then explain it.
- Generate `llms.txt` and a Markdown version of each page, so coding agents can use them.

## Milestones

| | Build | Done when |
|---|---|---|
| **1** | Workspace, CI, lexer, parser, static HTML output, escaping, diagnostics, Bun loader, Elysia `render` | The admin's `Login.whip` renders correctly and the escaping and fuzz tests pass |
| **2** | `whippet check`, typed props, ESLint parser and first rules, formatter, highlighting | A misspelled prop fails with the right line and column; formatting twice changes nothing |
| **3** | `@server`, snapshots, actions, bindings, morphing | The todo example works, and every security requirement has a passing test |
| **4** | `@client`, captures, `show`, `pending`, modals, events | All handler rules are tested, including that no full object is ever captured |
| **5** | The complete admin example | Every item in its checklist passes in Playwright |
| **6** | Remaining lint rules, full docs, playground, `create-whippet`, VS Code extension | A new user can finish the tutorial from an empty folder; `bun run check` is clean |
| **7** | Replace Alpine with a small signals-based runtime | The same browser tests pass under a CSP without `unsafe-eval`, with no template changes |

## The admin example

This is the acceptance test for the language. It uses `bun:sqlite` and invented demo data. Its `db.ts`, `auth.ts` and `format.ts` have been run successfully. `server.ts` and the `.whip` files need Whippet and have not been run.

It covers sign-in with two roles, an overview with a chart and activity feed, users with search, filter, sorting, paging, add, edit and delete, orders with status changes, and store settings.

**Checklist**

- [ ] Sign-in works without JavaScript; wrong details show one generic error
- [ ] Staff cannot open Users or Settings, and cannot call their actions directly
- [ ] Losing a session or role takes effect on the very next action
- [ ] Search keeps focus and text while results update, even on a slow connection
- [ ] Sorting, filters and paging combine correctly
- [ ] The dialog traps focus, closes with Escape and returns focus to its opener
- [ ] Invalid input shows errors beside each field and keeps what was typed
- [ ] The user id in the edit form cannot be changed from the browser
- [ ] Nobody can delete their own account or remove their own admin role
- [ ] Two people changing the same order: the second sees a clear message
- [ ] Every page works at 360 pixels wide, with a keyboard, and in dark mode

Before real use it still needs login rate limiting, invitations or password setup for new users, and cleanup of expired sessions. Build these only if asked.

Start it with:

```bash
ADMIN_PASSWORD=choose-one WHIPPET_SECRET="$(openssl rand -hex 32)" bun examples/admin/server.ts
```

## Example source files

Create each file at the path in its heading.

### examples/admin/server.ts

```ts
import { Elysia, t } from "elysia";
import { whippet } from "whippet-lang/elysia";
import { currentUser, requireUser, signIn, signOut } from "./auth";
import { seed, type User } from "./db";
import AdminLayout from "./views/AdminLayout.whip";
import Dashboard from "./views/Dashboard.whip";
import Login from "./views/Login.whip";
import Orders from "./views/Orders.whip";
import Settings from "./views/Settings.whip";
import Users from "./views/Users.whip";

declare module "whippet-lang" {
  interface Context {
    user: User | null;
  }
}

await seed();

const secret = Bun.env.WHIPPET_SECRET;
if (!secret) throw new Error("Set WHIPPET_SECRET to at least 32 random bytes");

const app = new Elysia()
  .use(
    whippet({
      secret,
      context: ({ cookie }) => ({ user: currentUser(cookie.session?.value as string | undefined) }),
      // Binds signed snapshots to one user, so they cannot be used from another account.
      identity: (ctx) => ctx.user?.id.toString() ?? "guest",
    }),
  )
  .get("/admin.css", () => Bun.file(new URL("./admin.css", import.meta.url)))
  .get("/", ({ redirect }) => redirect("/admin"))
  .get("/login", ({ render }) => render(Login, { error: null }))
  .post(
    "/login",
    async ({ body, cookie, redirect, render }) => {
      const token = await signIn(body.email, body.password);
      if (!token) return render(Login, { error: "Wrong email or password." }, { status: 401 });
      cookie.session?.set({
        value: token,
        httpOnly: true,
        sameSite: "lax",
        secure: Bun.env.NODE_ENV === "production",
        path: "/",
        maxAge: 8 * 60 * 60,
      });
      return redirect("/admin", 303);
    },
    { body: t.Object({ email: t.String({ maxLength: 254 }), password: t.String({ maxLength: 200 }) }) },
  )
  .post("/logout", ({ cookie, redirect }) => {
    signOut(cookie.session?.value as string | undefined);
    cookie.session?.remove();
    return redirect("/login", 303);
  })
  .group("/admin", (admin) =>
    admin
      .get("/", ({ render, whippet }) =>
        render(Dashboard, {}, { layout: AdminLayout, layoutProps: { title: "Overview", user: requireUser(whippet) } }),
      )
      .get("/users", ({ render, whippet }) =>
        render(Users, {}, { layout: AdminLayout, layoutProps: { title: "Users", user: requireUser(whippet) } }),
      )
      .get("/orders", ({ render, whippet }) =>
        render(Orders, {}, { layout: AdminLayout, layoutProps: { title: "Orders", user: requireUser(whippet) } }),
      )
      .get("/settings", ({ render, whippet }) =>
        render(Settings, {}, { layout: AdminLayout, layoutProps: { title: "Settings", user: requireUser(whippet) } }),
      ),
  )
  .listen(Number(Bun.env.PORT ?? 3000));

console.log(`Admin running at ${app.server?.url}`);
export type App = typeof app;
```

### examples/admin/auth.ts

```ts
import { redirect } from "whippet-lang";
import { db, findUser, type Role, type User } from "./db";

const SESSION_MS = 8 * 60 * 60 * 1000;

const digest = (token: string) => new Bun.CryptoHasher("sha256").update(token).digest("hex");

// Verified when the email is unknown, so response time does not reveal which emails exist.
const dummyHash = await Bun.password.hash(crypto.randomUUID());

/** Returns a new session token, or null if the credentials are wrong. */
export async function signIn(email: string, password: string): Promise<string | null> {
  const row = db.query("SELECT id, passwordHash FROM users WHERE email = $email").get({ email }) as {
    id: number;
    passwordHash: string | null;
  } | null;
  const valid = await Bun.password.verify(password, row?.passwordHash ?? dummyHash);
  if (!row?.passwordHash || !valid) return null;

  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  db.query("INSERT INTO sessions VALUES ($hash, $userId, $expiresAt)").run({
    hash: digest(token),
    userId: row.id,
    expiresAt: Date.now() + SESSION_MS,
  });
  return token;
}

export function currentUser(token: string | undefined): User | null {
  if (!token) return null;
  const session = db
    .query("SELECT userId FROM sessions WHERE tokenHash = $hash AND expiresAt > $now")
    .get({ hash: digest(token), now: Date.now() }) as { userId: number } | null;
  return session && findUser(session.userId);
}

export function signOut(token: string | undefined): void {
  if (token) db.query("DELETE FROM sessions WHERE tokenHash = $hash").run({ hash: digest(token) });
}

/** For `guard`: runs on mount and again before every action. */
export function requireUser(ctx: { user: User | null }): User {
  if (!ctx.user) throw redirect("/login");
  return ctx.user;
}

export function requireRole(ctx: { user: User | null }, role: Role): User {
  const user = requireUser(ctx);
  if (user.role !== role) throw redirect("/admin");
  return user;
}
```

### examples/admin/db.ts

```ts
import { Database } from "bun:sqlite";

export type Role = "admin" | "staff";
export type OrderStatus = "pending" | "paid" | "shipped" | "refunded";
export type SortKey = "name" | "email" | "role" | "createdAt";

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
}

export interface Order {
  id: number;
  customer: string;
  totalCents: number;
  status: OrderStatus;
  createdAt: string;
}

export interface Settings {
  storeName: string;
  supportEmail: string;
  maintenance: boolean;
}

export interface Page<T> {
  rows: T[];
  total: number;
  page: number;
  pages: number;
}

export const db = new Database(Bun.env.DATABASE_PATH ?? ":memory:", { strict: true });

db.run("PRAGMA foreign_keys = ON");
db.run(`CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('admin','staff')),
  passwordHash TEXT, createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
db.run(`CREATE TABLE IF NOT EXISTS sessions (
  tokenHash TEXT PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expiresAt INTEGER NOT NULL)`);
db.run(`CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, customer TEXT NOT NULL, totalCents INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','paid','shipped','refunded')),
  createdAt TEXT NOT NULL)`);
db.run(`CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1), storeName TEXT NOT NULL,
  supportEmail TEXT NOT NULL, maintenance INTEGER NOT NULL)`);
db.run(`CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY, actor TEXT NOT NULL, message TEXT NOT NULL,
  createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);

const PAGE_SIZE = 10;
const USER_COLUMNS = "id, name, email, role, createdAt";

// Identifiers cannot be bound as parameters, so they only ever come from this map.
const SORT_COLUMNS: Record<SortKey, string> = {
  name: "name COLLATE NOCASE",
  email: "email",
  role: "role",
  createdAt: "createdAt",
};

const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

function paginate<T>(rows: (offset: number) => T[], total: number, requested: number): Page<T> {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, requested), pages);
  return { rows: rows((page - 1) * PAGE_SIZE), total, page, pages };
}

export function listUsers(query: {
  q: string;
  role: Role | "all";
  sort: SortKey;
  descending: boolean;
  page: number;
}): Page<User> {
  const where = `(name LIKE $like ESCAPE '\\' OR email LIKE $like ESCAPE '\\')
    AND ($role = 'all' OR role = $role)`;
  const params = { like: likePattern(query.q), role: query.role };
  const { total } = db.query(`SELECT count(*) AS total FROM users WHERE ${where}`).get(params) as { total: number };
  const order = `${SORT_COLUMNS[query.sort]} ${query.descending ? "DESC" : "ASC"}, id`;
  const select = db.query(
    `SELECT ${USER_COLUMNS} FROM users WHERE ${where} ORDER BY ${order} LIMIT ${PAGE_SIZE} OFFSET $offset`,
  );
  return paginate((offset) => select.all({ ...params, offset }) as User[], total, query.page);
}

export const findUser = (id: number) =>
  db.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $id`).get({ id }) as User | null;

export const emailTaken = (email: string, exceptId: number | null) =>
  db.query("SELECT 1 FROM users WHERE email = $email AND id IS NOT $exceptId").get({ email, exceptId }) !== null;

export function saveUser(input: { id: number | null; name: string; email: string; role: Role }): void {
  const { id, ...fields } = input;
  if (id === null) {
    db.query("INSERT INTO users (name, email, role) VALUES ($name, $email, $role)").run(fields);
  } else {
    db.query("UPDATE users SET name = $name, email = $email, role = $role WHERE id = $id").run({ ...fields, id });
  }
}

export const deleteUser = (id: number) => db.query("DELETE FROM users WHERE id = $id").run({ id }).changes > 0;

export function listOrders(query: { status: OrderStatus | "all"; page: number }): Page<Order> {
  const where = "($status = 'all' OR status = $status)";
  const params = { status: query.status };
  const { total } = db.query(`SELECT count(*) AS total FROM orders WHERE ${where}`).get(params) as { total: number };
  const select = db.query(
    `SELECT * FROM orders WHERE ${where} ORDER BY createdAt DESC, id DESC LIMIT ${PAGE_SIZE} OFFSET $offset`,
  );
  return paginate((offset) => select.all({ ...params, offset }) as Order[], total, query.page);
}

const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ["paid"],
  paid: ["shipped", "refunded"],
  shipped: ["refunded"],
  refunded: [],
};

export const nextStatuses = (status: OrderStatus) => TRANSITIONS[status];

/** Compare-and-set: returns false if the order moved on since the page was rendered. */
export function moveOrder(id: number, from: OrderStatus, to: OrderStatus): boolean {
  if (!TRANSITIONS[from].includes(to)) return false;
  return db.query("UPDATE orders SET status = $to WHERE id = $id AND status = $from").run({ id, from, to }).changes > 0;
}

export function getStats() {
  return db
    .query(
      `SELECT count(*) AS orders,
              coalesce(sum(CASE WHEN status IN ('paid','shipped') THEN totalCents END), 0) AS revenueCents,
              coalesce(sum(status = 'pending'), 0) AS pending,
              (SELECT count(*) FROM users) AS users
       FROM orders`,
    )
    .get() as { orders: number; revenueCents: number; pending: number; users: number };
}

/** Paid and shipped revenue for the last 12 months, oldest first, with empty months as zero. */
export function revenueByMonth(): { month: string; cents: number }[] {
  return db
    .query(
      `WITH RECURSIVE n(i) AS (SELECT 11 UNION ALL SELECT i - 1 FROM n WHERE i > 0),
         months AS (SELECT strftime('%Y-%m', 'now', 'start of month', '-' || i || ' months') AS month FROM n)
       SELECT months.month, coalesce(sum(o.totalCents), 0) AS cents
       FROM months LEFT JOIN orders o
         ON strftime('%Y-%m', o.createdAt) = months.month AND o.status IN ('paid','shipped')
       GROUP BY months.month ORDER BY months.month`,
    )
    .all() as { month: string; cents: number }[];
}

export function getSettings(): Settings {
  const row = db.query("SELECT storeName, supportEmail, maintenance FROM settings WHERE id = 1").get() as {
    storeName: string;
    supportEmail: string;
    maintenance: number;
  };
  return { ...row, maintenance: row.maintenance === 1 };
}

export function saveSettings(settings: Settings): void {
  db.query(
    "UPDATE settings SET storeName = $storeName, supportEmail = $supportEmail, maintenance = $maintenance WHERE id = 1",
  ).run({ ...settings, maintenance: settings.maintenance ? 1 : 0 });
}

export const logActivity = (actor: string, message: string) =>
  db.query("INSERT INTO activity (actor, message) VALUES ($actor, $message)").run({ actor, message });

export const recentActivity = () =>
  db.query("SELECT id, actor, message, createdAt FROM activity ORDER BY id DESC LIMIT 8").all() as {
    id: number;
    actor: string;
    message: string;
    createdAt: string;
  }[];

/** Fills an empty database with invented demo data. The password comes from the environment. */
export async function seed(): Promise<void> {
  if (db.query("SELECT 1 FROM settings").get()) return;
  const password = Bun.env.ADMIN_PASSWORD;
  if (!password) throw new Error("Set ADMIN_PASSWORD before the first start");
  const hash = await Bun.password.hash(password);

  db.transaction(() => {
    db.query("INSERT INTO settings VALUES (1, 'Demo Store', 'support@example.com', 0)").run();
    const addUser = db.query("INSERT INTO users (name, email, role, passwordHash) VALUES (?, ?, ?, ?)");
    addUser.run("Demo Admin", "admin@example.com", "admin", hash);
    for (let i = 1; i <= 34; i++) addUser.run(`Staff ${i}`, `staff${i}@example.com`, "staff", null);

    const addOrder = db.query(
      "INSERT INTO orders (customer, totalCents, status, createdAt) VALUES (?, ?, ?, datetime('now', ?))",
    );
    const statuses: OrderStatus[] = ["paid", "shipped", "shipped", "refunded", "paid"];
    for (let i = 0; i < 240; i++) {
      const status = i < 9 ? "pending" : (statuses[i % statuses.length] ?? "paid");
      addOrder.run(`Customer ${(i * 7) % 90}`, 1500 + ((i * 7919) % 24000), status, `-${Math.floor(i * 1.5)} days`);
    }
  })();
}
```

### examples/admin/format.ts

```ts
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usdCompact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});
const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

export const money = (cents: number) => usd.format(cents / 100);
export const moneyCompact = (cents: number) => usdCompact.format(cents / 100);
/** SQLite stores UTC as "YYYY-MM-DD HH:MM:SS". */
export const date = (value: string) => day.format(new Date(`${value.replace(" ", "T")}Z`));
export const monthName = (value: string) => month.format(new Date(`${value}-01T00:00:00Z`));

/** Smallest round axis maximum that is at least `value` and has a round midpoint. */
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 4, 6, 8, 10].find((step) => step * power >= value) ?? 10) * power;
}
```

### examples/admin/views/AdminLayout.whip

```pug
@import type { User } from "../db"

@props
  title: string
  user: User

@client
  state menuOpen = false
  state toast = ""

@let links = [
  { href: "/admin", label: "Overview", adminOnly: false },
  { href: "/admin/users", label: "Users", adminOnly: true },
  { href: "/admin/orders", label: "Orders", adminOnly: false },
  { href: "/admin/settings", label: "Settings", adminOnly: true },
]

@doctype
html(lang="en")
  head
    meta(charset="utf-8")
    meta(name="viewport" content="width=device-width, initial-scale=1")
    title {title} · Admin
    link(rel="stylesheet" href="/admin.css")
    @whippetHead
  body(on:toast.window={toast = $event.detail.message})
    a.skip(href="#main") Skip to content
    header.topbar
      button.menu(
        type="button"
        aria-controls="nav"
        aria-expanded={menuOpen}
        on:click={menuOpen = !menuOpen}
      ) Menu
      strong Admin
      form.account(method="post" action="/logout")
        span {user.name}
        button(type="submit") Log out

    .shell
      nav#nav(.open={menuOpen} aria-label="Main")
        @for link in links key link.href
          @if !link.adminOnly || user.role === "admin"
            a(href={link.href} aria-current={link.label === title ? "page" : null}) {link.label}

      main#main
        h1 {title}
        @children

    .toast(role="status" show={toast !== ""})
      span {toast}
      button(type="button" on:click={toast = ""}) Dismiss
```

### examples/admin/views/Login.whip

```pug
@props
  error: string | null

@doctype
html(lang="en")
  head
    meta(charset="utf-8")
    meta(name="viewport" content="width=device-width, initial-scale=1")
    title Log in · Admin
    link(rel="stylesheet" href="/admin.css")
  body.login
    // A plain form: logging in works without JavaScript.
    form.panel(method="post" action="/login")
      h1 Log in
      @if error
        p.error(role="alert") {error}
      label
        | Email
        input(name="email" type="email" autocomplete="username" required autofocus)
      label
        | Password
        input(name="password" type="password" autocomplete="current-password" required)
      button.primary(type="submit") Log in
```

### examples/admin/views/Dashboard.whip

```pug
@import { requireUser } from "../auth"
@import { getStats, recentActivity, revenueByMonth } from "../db"
@import { date, moneyCompact } from "../format"
@import ColumnChart from "./components/ColumnChart.whip"
@import StatTile from "./components/StatTile.whip"

@server
  guard requireUser(ctx)
  load stats = getStats()
  load revenue = revenueByMonth()
  load activity = recentActivity()

  // Loads run again before every render, so an empty action is a refresh.
  action refresh()

.toolbar
  button(type="button" disabled={pending(refresh)} on:click={refresh()}) Refresh

section.tiles(aria-label="Key figures")
  StatTile(label="Revenue, all time" value={moneyCompact(stats.revenueCents)})
  StatTile(label="Orders" value={stats.orders.toLocaleString("en-US")} href="/admin/orders")
  StatTile(label="Waiting for payment" value={stats.pending.toLocaleString("en-US")})
  StatTile(label="Users" value={stats.users.toLocaleString("en-US")})

section.panel
  ColumnChart(title="Revenue by month, last 12 months" points={revenue})

section.panel
  h2 Recent activity
  @if activity.length === 0
    p.empty No changes yet.
  @else
    ul.activity
      @for entry in activity key entry.id
        li
          strong {entry.actor}
          span {entry.message}
          time(datetime={entry.createdAt}) {date(entry.createdAt)}
```

### examples/admin/views/Users.whip

```pug
@import { requireRole } from "../auth"
@import { deleteUser, emailTaken, findUser, listUsers, logActivity, saveUser } from "../db"
@import { date } from "../format"

@server
  guard requireRole(ctx, "admin")

  // A `t.` schema makes a value bindable: the browser may propose it, and it is validated.
  state q: t.String({ maxLength: 100 }) = ""
  state role: t.UnionEnum(["all", "admin", "staff"]) = "all"
  state form: t.Nullable(t.Object({
    id: t.Nullable(t.Integer()),
    name: t.String({ maxLength: 100 }),
    email: t.String({ maxLength: 254 }),
    role: t.UnionEnum(["admin", "staff"]),
  })) = null

  // Plain types are signed and can only change on the server.
  state sort: "name" | "email" | "role" | "createdAt" = "name"
  state descending = false
  state page = 1

  load users = listUsers({ q, role, sort, descending, page })

  action filter()
    page = 1

  action sortBy(key: t.UnionEnum(["name", "email", "role", "createdAt"]))
    descending = sort === key ? !descending : false
    sort = key
    page = 1

  action goTo(target: t.Integer({ minimum: 1 }))
    page = target

  action create()
    form = { id: null, name: "", email: "", role: "staff" }

  action edit(id: t.Integer())
    const user = findUser(id)
    form = user && { id: user.id, name: user.name, email: user.email, role: user.role }

  action close()
    form = null

  action save()
    if (!form) return
    const name = form.name.trim()
    const email = form.email.trim().toLowerCase()
    const problems: Record<string, string> = {}
    if (name === "") problems.name = "Enter a name."
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.email = "Enter a valid email."
    else if (emailTaken(email, form.id)) problems.email = "This email is already in use."
    if (form.id === ctx.user!.id && form.role !== "admin") problems.role = "You cannot remove your own admin role."
    if (Object.keys(problems).length > 0) return fail(problems)

    saveUser({ id: form.id, name, email, role: form.role })
    logActivity(ctx.user!.name, `${form.id === null ? "Added" : "Updated"} user ${name}`)
    form = null
    dispatch("toast", { message: "User saved." })

  action remove(id: t.Integer())
    if (id === ctx.user!.id) return fail({ list: "You cannot delete your own account." })
    const user = findUser(id)
    if (user && deleteUser(id)) {
      logActivity(ctx.user!.name, `Deleted user ${user.name}`)
      dispatch("toast", { message: "User deleted." })
    }

@client
  state confirming: number | null = null

@let columns = [
  { key: "name", label: "Name" },
  { key: "email", label: "Email" },
  { key: "role", label: "Role" },
  { key: "createdAt", label: "Created" },
] as const

.toolbar
  label
    | Search
    input(type="search" bind:value={q} on:input.debounce.300ms={filter()})
  label
    | Role
    select(bind:value={role} on:change={filter()})
      option(value="all") All roles
      option(value="admin") Admin
      option(value="staff") Staff
  button.primary(type="button" on:click={create()}) Add user

@if errors.list
  p.error(role="alert") {errors.list}

section.panel.scroll(aria-busy={pending()})
  table
    thead
      tr
        @for column in columns key column.key
          th(scope="col" aria-sort={sort !== column.key ? null : descending ? "descending" : "ascending"})
            button.sort(type="button" on:click={sortBy(column.key)}) {column.label}
        th(scope="col") Actions
    tbody
      @for user in users.rows key user.id
        tr
          td {user.name}
          td {user.email}
          td {user.role}
          td {date(user.createdAt)}
          td.actions
            // `user.id` is a server value, so the compiler embeds only that number.
            span(show={confirming !== user.id})
              button(type="button" on:click={edit(user.id)}) Edit
              button(type="button" on:click={confirming = user.id}) Delete
            span(show={confirming === user.id})
              button.danger(type="button" on:click={remove(user.id); confirming = null}) Confirm delete
              button(type="button" on:click={confirming = null}) Cancel
      @empty
        tr
          td.empty(colspan="5") No users match these filters.

nav.pager(aria-label="Pages")
  button(type="button" disabled={users.page <= 1} on:click={goTo(users.page - 1)}) Previous
  span Page {users.page} of {users.pages} · {users.total} users
  button(type="button" disabled={users.page >= users.pages} on:click={goTo(users.page + 1)}) Next

@if form
  dialog(modal aria-labelledby="form-title" on:cancel.prevent={close()})
    form(on:submit.prevent={save()})
      h2#form-title {form.id === null ? "Add user" : "Edit user"}
      label
        | Name
        input(bind:value={form.name} autofocus aria-invalid={!!errors.name} aria-describedby="name-error")
      p#name-error.error {errors.name}
      label
        | Email
        input(type="email" bind:value={form.email} aria-invalid={!!errors.email} aria-describedby="email-error")
      p#email-error.error {errors.email}
      label
        | Role
        select(bind:value={form.role} aria-invalid={!!errors.role} aria-describedby="role-error")
          option(value="staff") Staff
          option(value="admin") Admin
      p#role-error.error {errors.role}
      .actions
        button(type="button" on:click={close()}) Cancel
        button.primary(type="submit" disabled={pending(save)}) Save
```

### examples/admin/views/Orders.whip

```pug
@import { requireUser } from "../auth"
@import { listOrders, logActivity, moveOrder, nextStatuses } from "../db"
@import { date, money } from "../format"
@import StatusBadge from "./components/StatusBadge.whip"

@server
  guard requireUser(ctx)

  state status: t.UnionEnum(["all", "pending", "paid", "shipped", "refunded"]) = "all"
  state page = 1

  load orders = listOrders({ status, page })

  action filter()
    page = 1

  action goTo(target: t.Integer({ minimum: 1 }))
    page = target

  action move(
    id: t.Integer(),
    from: t.UnionEnum(["pending", "paid", "shipped", "refunded"]),
    to: t.UnionEnum(["pending", "paid", "shipped", "refunded"]),
  )
    if (!moveOrder(id, from, to)) return fail({ list: `Order ${id} was already changed. The list is now up to date.` })
    logActivity(ctx.user!.name, `Marked order ${id} as ${to}`)
    dispatch("toast", { message: `Order ${id} is now ${to}.` })

.toolbar
  label
    | Status
    select(bind:value={status} on:change={filter()})
      option(value="all") All orders
      option(value="pending") Pending
      option(value="paid") Paid
      option(value="shipped") Shipped
      option(value="refunded") Refunded

@if errors.list
  p.error(role="alert") {errors.list}

section.panel.scroll(aria-busy={pending()})
  table
    thead
      tr
        th(scope="col") Order
        th(scope="col") Customer
        th(scope="col") Date
        th.number(scope="col") Total
        th(scope="col") Status
        th(scope="col") Actions
    tbody
      @for order in orders.rows key order.id
        tr
          td {order.id}
          td {order.customer}
          td {date(order.createdAt)}
          td.number {money(order.totalCents)}
          td
            StatusBadge(status={order.status})
          td.actions
            @for next in nextStatuses(order.status) key next
              button(
                type="button"
                disabled={pending(move)}
                on:click={move(order.id, order.status, next)}
              ) Mark {next}
      @empty
        tr
          td.empty(colspan="6") No orders with this status.

nav.pager(aria-label="Pages")
  button(type="button" disabled={orders.page <= 1} on:click={goTo(orders.page - 1)}) Previous
  span Page {orders.page} of {orders.pages} · {orders.total} orders
  button(type="button" disabled={orders.page >= orders.pages} on:click={goTo(orders.page + 1)}) Next
```

### examples/admin/views/Settings.whip

```pug
@import { requireRole } from "../auth"
@import { getSettings, logActivity, saveSettings } from "../db"

@server
  guard requireRole(ctx, "admin")

  state form: t.Object({
    storeName: t.String({ maxLength: 80 }),
    supportEmail: t.String({ maxLength: 254 }),
    maintenance: t.Boolean(),
  }) = getSettings()

  action save()
    const storeName = form.storeName.trim()
    const supportEmail = form.supportEmail.trim()
    if (storeName === "") return fail({ storeName: "Enter a store name." })
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)) return fail({ supportEmail: "Enter a valid email." })
    form = { ...form, storeName, supportEmail }
    saveSettings(form)
    logActivity(ctx.user!.name, "Updated store settings")
    dispatch("toast", { message: "Settings saved." })

form.panel(on:submit.prevent={save()})
  label
    | Store name
    input(bind:value={form.storeName} aria-invalid={!!errors.storeName} aria-describedby="store-error")
  p#store-error.error {errors.storeName}
  label
    | Support email
    input(type="email" bind:value={form.supportEmail} aria-invalid={!!errors.supportEmail} aria-describedby="email-error")
  p#email-error.error {errors.supportEmail}
  label.check
    input(type="checkbox" bind:checked={form.maintenance})
    | Maintenance mode
  button.primary(type="submit" disabled={pending(save)}) Save settings
```

### examples/admin/views/components/StatTile.whip

```pug
@props
  label: string
  value: string
  href: string | null = null

.tile
  span.label {label}
  strong {value}
  @if href
    a(href={href}) View
```

### examples/admin/views/components/StatusBadge.whip

```pug
@import type { OrderStatus } from "../../db"

@props
  status: OrderStatus

// Icon and label carry the meaning, so it never depends on color alone.
@match status
  @case "pending"
    span.badge.warning
      span(aria-hidden="true") ◷
      | Pending
  @case "paid"
    span.badge.good
      span(aria-hidden="true") ✓
      | Paid
  @case "shipped"
    span.badge.neutral
      span(aria-hidden="true") →
      | Shipped
  @case "refunded"
    span.badge.critical
      span(aria-hidden="true") ↩
      | Refunded
```

### examples/admin/views/components/ColumnChart.whip

```pug
@import { moneyCompact, money, monthName, niceMax } from "../../format"

@props
  title: string
  points: { month: string, cents: number }[]

@let max = niceMax(Math.max(...points.map((point) => point.cents)))

// One series, so the title names it and no legend is needed.
figure.chart
  figcaption {title}
  .plot
    .axis(aria-hidden="true")
      span {moneyCompact(max)}
      span {moneyCompact(max / 2)}
      span $0
    .columns
      @for point in points key point.month
        // The whole column band is the hover and focus target, not only the bar.
        .band(tabindex="0" aria-label="{monthName(point.month)}: {money(point.cents)}")
          .bar(style:height="{(point.cents / max) * 100}%")
          span.tick(aria-hidden="true") {monthName(point.month)}
          span.tip(aria-hidden="true") {money(point.cents)}
  details
    summary Show as table
    table
      thead
        tr
          th(scope="col") Month
          th.number(scope="col") Revenue
      tbody
        @for point in points key point.month
          tr
            td {point.month}
            td.number {money(point.cents)}
```

### examples/admin/admin.css

```css
:root {
  color-scheme: light dark;
  --page: light-dark(#f5f5f5, #101010);
  --surface: light-dark(#ffffff, #191919);
  --text: light-dark(#191919, #efefef);
  --muted: light-dark(#666666, #9c9c9c);
  --line: light-dark(#dedede, #383838);
  --accent: light-dark(#1b64be, #84b9f3);
  --on-accent: light-dark(#ffffff, #101010);
  --series-1: light-dark(#257de0, #338ced);
  --error: light-dark(#b3261e, #ff9a92);
}
* { box-sizing: border-box; min-width: 0; }
body { margin: 0; background: var(--page); color: var(--text); font: 16px/1.5 system-ui, sans-serif; }
a { color: var(--accent); }
h1 { margin: 0 0 1rem; font-size: 1.75rem; line-height: 1.2; }
h2 { margin: 0 0 .75rem; font-size: 1.15rem; }
button, input, select { min-height: 40px; padding: .4rem .75rem; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); color: inherit; font: inherit; }
button { cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.primary { border-color: var(--accent); background: var(--accent); color: var(--on-accent); }
.danger, .error { color: var(--error); }
.error { margin: .25rem 0; }
.error:empty { display: none; }
.skip { position: absolute; left: -999px; }
.skip:focus { left: 1rem; top: 1rem; z-index: 2; background: var(--surface); padding: .5rem; }

.topbar { display: flex; align-items: center; gap: 1rem; padding: .75rem 1rem; border-bottom: 1px solid var(--line); background: var(--surface); }
.account { display: flex; align-items: center; gap: .75rem; margin-left: auto; }
.menu { display: none; }
.shell { display: grid; grid-template-columns: 200px minmax(0, 1fr); }
#nav { display: flex; flex-direction: column; gap: .25rem; padding: 1rem; }
#nav a { padding: .5rem .75rem; border-radius: 6px; color: inherit; text-decoration: none; }
#nav a[aria-current] { background: var(--accent); color: var(--on-accent); }
main { padding: 1.5rem; }

.panel { margin-bottom: 1rem; padding: 1rem; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
.toolbar { display: flex; flex-wrap: wrap; align-items: end; gap: .75rem; margin-bottom: 1rem; }
label { display: grid; gap: .25rem; }
.check { display: flex; align-items: center; margin-block: 1rem; }
.check input { min-height: 0; }
form.panel, dialog form { display: grid; gap: .75rem; max-width: 480px; }
dialog { width: min(480px, calc(100vw - 2rem)); padding: 1.5rem; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: inherit; }
dialog::backdrop { background: rgb(0 0 0 / .5); }
.login { display: grid; min-height: 100vh; place-items: center; padding: 1rem; }
.login form { width: min(380px, 100%); }

.scroll { overflow-x: auto; }
[aria-busy="true"] { opacity: .7; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: .6rem .75rem; border-bottom: 1px solid var(--line); text-align: left; white-space: nowrap; }
.number { text-align: right; font-variant-numeric: tabular-nums; }
.sort { min-height: 0; padding: 0; border: 0; background: none; font-weight: 600; }
[aria-sort="ascending"] .sort::after { content: " ↑"; }
[aria-sort="descending"] .sort::after { content: " ↓"; }
.actions { display: flex; gap: .5rem; }
.empty { color: var(--muted); text-align: center; }
.pager { display: flex; align-items: center; gap: 1rem; }
.badge { display: inline-flex; gap: .4rem; padding: .1rem .6rem; border: 1px solid var(--badge); border-radius: 99px; }
.badge.good { --badge: #0aac23; } .badge.warning { --badge: #fbb315; }
.badge.critical { --badge: #dc3c3d; } .badge.neutral { --badge: var(--line); }

.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; margin-bottom: 1rem; }
.tile { display: grid; padding: 1rem; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
.tile .label { color: var(--muted); }
.tile strong { font-size: 1.75rem; }
.activity { margin: 0; padding: 0; list-style: none; }
.activity li { display: flex; flex-wrap: wrap; gap: .5rem; padding: .5rem 0; border-top: 1px solid var(--line); }
.activity time { margin-left: auto; color: var(--muted); }

.chart { margin: 0; }
.chart figcaption { margin-bottom: 1.75rem; font-weight: 600; }
.plot { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: .75rem; }
.axis { display: flex; flex-direction: column; justify-content: space-between; height: 220px; color: var(--muted); font-size: .8rem; text-align: right; }
.axis span { line-height: 0; }
.columns { display: grid; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; height: 220px; margin-bottom: 1.75rem; background: linear-gradient(var(--line) 1px, transparent 1px) 0 0 / 100% 50%; border-bottom: 1px solid var(--line); }
.band { position: relative; display: flex; align-items: end; justify-content: center; padding-inline: 1px; }
.bar { width: 100%; max-width: 24px; border-radius: 4px 4px 0 0; background: var(--series-1); }
.band:hover .bar, .band:focus .bar { filter: brightness(1.15); }
.tick { position: absolute; top: calc(100% + .35rem); color: var(--muted); font-size: .8rem; }
.tip { position: absolute; bottom: calc(100% + .25rem); z-index: 1; padding: .2rem .5rem; border: 1px solid var(--line); border-radius: 4px; background: var(--surface); font-size: .85rem; white-space: nowrap; visibility: hidden; }
.band:hover .tip, .band:focus .tip { visibility: visible; }
.band:first-child .tip { left: 0; } .band:last-child .tip { right: 0; }
.toast { position: fixed; right: 1rem; bottom: 1rem; display: flex; align-items: center; gap: 1rem; padding: .75rem 1rem; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); box-shadow: 0 4px 16px rgb(0 0 0 / .2); }

@media (max-width: 720px) {
  .menu { display: block; }
  .account span { display: none; }
  .shell { grid-template-columns: minmax(0, 1fr); }
  #nav { display: none; }
  #nav.open { display: flex; }
  main { padding: 1rem; }
  .band:nth-child(even) .tick { display: none; }
}
```
