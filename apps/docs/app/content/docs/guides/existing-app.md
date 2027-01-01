---
title: Adding Whippet to an existing Elysia app
description: Mount pages, layouts and sessions in an app that already has its own server.ts.
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

Whippet is an Elysia plugin first. An app that already has its own `server.ts`, routes and plugins adds pages, layouts and sessions with one `.use()`, and keeps everything else. `examples/dropin` in the repository is such an app: it mounts the pages of `examples/site`, and one test suite checks that both answer every request the same way.

In your app's folder:

1. Add the package. It is not on npm yet, so point at a checkout of the repository: `bun add ../whippet/packages/whippet` (see [getting started](/getting-started) for the clone).
2. Add `bunfig.toml` and `preload.ts` from [below](#let-bun-import-whip-files), so Bun can import `.whip` files.
3. Put a page in `app/pages/index.whip`, for example `h1 Hello`, and create the `public` folder, even if it stays empty for now.
4. Change `server.ts` as below, with `sign-out.ts` next to it, and set `WHIPPET_SECRET` to at least 32 random bytes.

::Snippet(file="framework/existing-app.ts")

## How it works

### Let Bun import .whip files

Bun needs the Whippet loader before the first template is imported. Register it in a preload script, listed in `bunfig.toml` for both running and testing:

::Snippet(file="examples/dropin/bunfig.toml")

::Snippet(file="examples/dropin/preload.ts")

### Routes that use the session

Routes added to the app after `.use(whippet(...))` receive `session`, `whippet` (the context) and `render`. To keep such routes in their own module, type the function's parameter as `WhippetApp` from `whippet-lang/app`:

::Snippet(file="framework/sign-out.ts")

Apply it right after `.use(whippet(...))`, before the app's other routes, as the example above does. Elysia's types include every route registered so far, so an app that already has other routes is no longer a `WhippetApp` to TypeScript, even though it would work.

A fresh project can use the same function in its `app/server.ts`: `export default defineServer(signOut)`. That is how `examples/dropin` shares the routes of `examples/site`.

### What the plugin changes in your app

Some of the plugin's work is global in Elysia, so it also affects routes that were there before:

- **Unknown GET pages get the 404 page.** With `pages` set, a GET or HEAD request that no route matches is answered with the nearest `404.whip`. Other methods keep Elysia's answer.
- **Files in `public/` win over routes.** They are checked before routing, for GET and HEAD.
- **Thrown redirects and not-found errors are answered.** `throw redirect(url)` becomes a 303 and `throw notFound()` a 404, from any route.

### Running it

Start the app as before, for example with `bun server.ts`. In production, run it from source with the preload, as in development, and `NODE_ENV=production`. Each page compiles on its first request; run `whippet check` in CI so a broken template never gets that far.

## Options

- `root: import.meta.dir` makes `pages` and `public` relative to this file, so the app finds them whichever folder it is started from.
- The options are the ones a [config file](/guides/configuration) takes. To share one file between `whippet dev` and your server, import `whippet.config.ts` and spread it: `whippet({ ...config, root: import.meta.dir })`.
- Without `pages`, nothing is mounted, and you render templates from your own routes with `render`, as in [getting started](/getting-started).

## Security

- **Cross-site requests are refused for every route.** POST, PUT, PATCH and DELETE requests from another site's pages get 403, including requests to your JSON API. That protects routes that rely on cookies. Requests that send neither `Origin` nor `Sec-Fetch-Site`, such as those from curl or another server, are not affected. A route that must accept them, such as a webhook, goes in `crossSite.skip`; another of your own origins goes in `crossSite.allowOrigins`.
- **Errors are hidden in production.** With `production` on (by default when `NODE_ENV` is `production`), a server error is answered with a generic page and an id, and the details go to `onError` (by default the `logging` channels).

## Limits

::Callout(title="bun --hot does not reload templates" tone="warning")
  Bun's `--hot` and `--watch` modes reload when a TypeScript file changes, but not when a .whip file changes, because templates are loaded through a plugin that Bun does not watch. Restart the app after editing a template. `whippet dev` watches templates and reloads open pages, but it runs a Whippet project (a config and `app/pages`), not your own `server.ts`.

A bundle made with `Bun.build` does not work for mounted pages yet: the router finds pages on disk when the app starts and imports them by path, which a bundler cannot follow. `whippet build` solves this for Whippet projects only; see [deploying](/guides/deploying).
