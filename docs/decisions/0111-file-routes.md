# 0111: File routes

**Status:** accepted, 2026-12-30. Implements the routing part of [0004](0004-full-framework-scope.md).

## Mapping

`src/router/scan.ts` reads the pages directory synchronously when `whippet({ pages })` is called:

| File                      | Route        | Notes                                                     |
| ------------------------- | ------------ | --------------------------------------------------------- |
| `index.whip`              | `/`          | `users/index.whip` is `/users`                            |
| `about.whip`              | `/about`     |                                                           |
| `users/[id].whip`         | `/users/:id` | directories may be parameters too (`[org]/settings.whip`) |
| `docs/[...slug].whip`     | `/docs/*`    | the page sees `params.slug`, decoded; only as a file      |
| `_layout.whip`            | none         | wraps every page in its directory and below               |
| `404.whip`                | none         | not-found page for its directory and below                |
| `_anything.whip`, `x.txt` | none         | private components and other files are ignored            |

- Static names may use letters, digits, `-`, `_`, `.` and `~`; parameter names are identifiers. Anything else,
  and two files for the same route (`about.whip` and `about/index.whip`, or `[id].whip` and `[slug].whip`), stop
  startup with an error naming the file.
- **The directory must be named `pages`.** `@route` is only allowed under `pages/` (0004), and the compiler only
  sees the file name, so a pages directory with another name could never use `@route`. Failing at startup is
  clearer than a WHIP3005 on every page.
- **Order:** static segments before parameters before catch-alls, compared segment by segment, then by name. Elysia's
  router already prefers static segments; the explicit order makes the table deterministic and testable.

## Loading

Routes are registered when the plugin is created, but each page and layout module is imported on its first
request (`import()` through the registered `.whip` loader) and kept for the life of the process. Elysia's async
plugins are not picked up by `app.handle()` without awaiting `app.modules` (tested with 1.4.34), which would
break `app.use(whippet({ pages }))` in an existing app; lazy imports keep `whippet()` synchronous, keep startup
fast, and limit a compile error to the page that has it. A failed import is retried on the next request.
`whippet dev` restarts the server on changes (0120), so nothing reloads modules here.

## Mounting

`whippet({ pages: "./app/pages" })` registers one `GET` route per page on the plugin, after its `resolve`, so pages
get the resolved context and session like any route. `pages` and `public` resolve against the new `root` option,
which defaults to the working directory; a drop-in app passes `root: import.meta.dir`.
