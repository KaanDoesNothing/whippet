---
title: Configuration
description: "whippet.config.ts and defineConfig: every option, the secret and key rotation."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

A project's settings live in `whippet.config.ts` at its root. The file default-exports the options of the Elysia plugin, so a fresh project and an existing app that calls `app.use(whippet(config))` read the same object. `defineConfig` only adds the types.

::Snippet(file="framework/config-minimal.ts")

The file is optional. Without it, `whippet dev` and `whippet start` take the secret from the `WHIPPET_SECRET` environment variable and use the defaults below. `whippet.config.js` works too.

## How it works

### Where the config is read

- `whippet dev`, `whippet build` and `whippet start` import `whippet.config.ts` from the project folder (`--root`).
- `whippet build` compiles the config into `dist/server.js`. Values read from `Bun.env` are read when the server starts, not when it is built.
- An existing Elysia app imports the file itself and passes it to the plugin, adding `root: import.meta.dir` so folders are found wherever the app is started. See [adding Whippet to an existing app](/guides/existing-app).

::Callout(title="One object, two names")
  `WhippetConfig` from `whippet-lang/config` and `WhippetOptions` from `whippet-lang/elysia` are the same type. There is no setting that only one of them understands.
## Options

### Every option

This config sets the core options, most to their defaults. The [configuration reference](/reference/options) lists every key, features included, with its type and default:

::Snippet(file="framework/whippet.config.ts")

| Option | Default | What it does |
| --- | --- | --- |
| `secret` | required | At least 32 bytes, or an array of keys. The first key signs and encrypts; every key verifies and decrypts. A short or missing key stops the server from starting. Whippet never makes one up, because a generated key would sign everyone out on every restart. |
| `session` | off | Turns sessions on. `{}` is an encrypted cookie for 8 hours. Fields: `store` (`"cookie"`, `sqliteSessionStore(db)`, `memorySessionStore()` or your own), `maxAge` (seconds or `"8h"`), `rolling` (`false`) and `cookieName` (`"whippet_session"`). See [sessions and sign-in](/guides/sessions). |
| `auth.loginPath` | `"/login"` | Where `requireSession` and `requireRole` send signed-out visitors. Checked at startup. |
| `crossSite` | on | The check that refuses cross-site POST, PUT, PATCH and DELETE requests. `allowOrigins` lists other origins whose pages may send them, such as `"https://admin.example.com"` (origins only, no paths). `skip(request)` exempts requests, such as webhooks that are signed by their sender. `false` turns the check off. |
| `pages` | `"app/pages"` when it exists | The folder of file routes. It must be named `pages`. See [pages and routing](/guides/routing). |
| `api` | `"app/api"` when it exists | The folder of server routes, served under `/api`. It must be named `api`. See [server routes](/guides/server-routes). |
| `middleware` | `"app/middleware"` when it exists | A folder of middleware that runs before every page and server route. See [middleware](/guides/middleware). |
| `site` | none | `{ url, sitemap }`: the site's public address, for canonical links, Open Graph URLs and `/sitemap.xml`. See [head and SEO](/guides/head-and-seo). |
| `i18n` | off | `{ locales, defaultLocale, strategy, messages, detect }`: every page in every language, under `/de/...`. See [internationalization](/guides/internationalization). |
| `public` | `"public"` when it exists | A folder of static files, served as they are at the site's root. |
| `root` | the project folder | What `pages` and `public` are relative to. In a config file it is itself relative to the project folder. In an existing app it defaults to the working directory, so pass `import.meta.dir`. |
| `production` | `false` in `whippet dev`, `true` in `whippet start` | Hides error details from responses and uses the `__Host-` cookie with `Secure`. In an existing app the default is `NODE_ENV === "production"`. |
| `onError` | an `error` record through `logging` | Receives each server error in production, with the id shown to the visitor, so a report can be matched to the log. In development it receives the errors that `error.whip` or a server route answers. To choose where errors are written, set `logging` instead. |
| `context` | an empty object | Builds the per-request `Context` that templates see as `ctx`. It receives the request, cookies, headers and `session`. Required once you add required fields to `Context`. |
| `identity` | the session's id | Names who a live component's state belongs to, so it cannot be replayed from another account. Used from milestone 5. |
| `path` | `"/_whippet"` | Where the browser will send live component actions, from milestone 5. |

## Security

### The secret

Make one with 32 random bytes, and keep it out of the source:

::Snippet(file="framework/secret.sh")

- Use the same secret on every instance of the app and across restarts. A new secret ends every session.
- To rotate it, put the new key first and keep the old one: `secret: [newKey, oldKey]`. Cookies made with the old key still open, and are sealed again with the new key on the next request. Remove the old key once nothing made with it can still be valid: after the session `maxAge`.
- Each use gets its own key, derived from the secret: one for sessions, one for live component state and one for future tokens. A value made for one use is never accepted for another.

## Limits

- Values read from `Bun.env` in the config are read when the server starts, not when it is built.
- Whippet never makes up a secret: a short or missing key stops the server from starting.
