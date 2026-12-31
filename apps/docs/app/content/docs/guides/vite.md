---
title: Vite
description: "Use .whip and .md files in a Vite app with whippet-lang/vite, or let Vite make a Whippet project's browser scripts."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

Whippet works with Vite in two ways. In a Vite app, the `whippet-lang/vite` plugin compiles `.whip` and `.md` files with the same compiler as Bun, renders them on the server through Vite, and gives their client code to the browser with Vite's hot updates. In a Whippet project, `vite: true` in the config lets Vite make the browser scripts instead of `Bun.build`. Both run on Bun: start Vite with `bun --bun vite`. Tested with Vite 8.

::Snippet(file="examples/vite-app/vite.config.ts")

## Whippet inside a Vite app

The Vite app example in the repository, `examples/vite-app`, is a plain Vite project with a small Elysia server. The browser entry imports `virtual:whippet/client`, which starts the client code of every template:

::Snippet(file="examples/vite-app/src/main.ts")

The server entry imports templates like any module and renders them with `render()`, which returns the HTML and the CSS of everything the page imports:

::Snippet(file="examples/vite-app/src/entry-server.ts")

The page is an ordinary template, with a Markdown file and a component with client code:

::Snippet(file="examples/vite-app/src/pages/Home.whip")

In development, the server runs Vite in middleware mode and loads the entry through Vite's SSR module runner, so an edited template shows on the next request. Build with two `vite build` runs, one for the browser and one with `--ssr` for the server, and the production server serves the built files without Vite:

::Snippet(file="vite/run.sh")

## Vite as Whippet's asset pipeline

Add `vite: true` to `whippet.config.ts` and install Vite (`bun add -d vite`):

::Snippet(file="vite/config.ts")


- `whippet build` makes the browser runtime, the push and navigation scripts and every page's client bundle with `vite build`, through your `vite.config.*` and its plugins. Pages link the same files; only the content hashes differ.
- `whippet dev` starts Vite's dev server next to the app and serves the runtime and each page's client modules from it, on the app's own origin. Vite's client connects for hot updates; a template change still restarts the app and reloads the page.

::Callout(title="Same pages, two bundlers" tone="note")
  Whippet's tests build the example site both ways and compare the HTML of every route. Vite support is as new as the rest of Whippet, which is an experiment.

## How it works

- **One compiler.** The plugin calls the same file loader as the Bun plugin: auto-imports, the config's Markdown settings, and Sass, Less and PostCSS for `@style` and imported stylesheets. Compiled code is TypeScript; Bun strips the types in both tools.
- **Server and browser.** The server module of a template goes to Vite's SSR environment. Its client module is `<file>.whip?whippet-client`, and `virtual:whippet/client` registers each one under its component id.
- **Whippet runs as it is.** On the server, every `whippet-lang` entry point stays an import that Bun loads, in development and in the `--ssr` bundle, so templates and your server share one runtime.
- **Errors.** A template that does not compile raises an error with every code frame and the position of the first error, which Vite's overlay shows. For a failed server render, `overlayPage(error)` returns a page that opens the overlay.
- **Hot updates.** A change to a template, a Markdown file or a stylesheet a template imports reloads the page: templates render on the server, so there is nothing to patch in place. Vite's own CSS and modules update as usual.

## Options

`whippetPlugin(options)` from `whippet-lang/vite`:

| Option     | Type       | Default                    | Example                                      |
| ---------- | ---------- | -------------------------- | -------------------------------------------- |
| `root`     | `string`   | Vite's root                | `"src"`: component ids relative to `src/`    |
| `dev`      | `boolean`  | `true` when serving        | `false`: compact output in development too   |
| `client`   | `string[]` | every `.whip` file         | `["/src/**/*.whip"]`: globs from Vite's root |
| `settings` | object     | read from `whippet.config` | the Markdown settings, given directly        |
| `reload`   | `boolean`  | `true`                     | `false`: leave page reloads to your server   |

`render(component, props, options?)` takes `context`, the values templates read as `ctx`, and returns `{ html, css, head }`.

In `whippet.config.ts`:

| Option | Type                              | Default | Example                                    |
| ------ | --------------------------------- | ------- | ------------------------------------------ |
| `vite` | `boolean` or `{ config: string }` | off     | `{ config: "vite.client.ts" }`: that file |

## Security

- The page module `whippet dev` serves names only `.whip` files inside the project, whatever its URL says.
- `overlayPage()` is for development. Never send it from production: it shows the error's message and code frame.
- A strict Content Security Policy blocks the socket Vite's client opens for hot updates in `whippet dev`, because it connects to Vite's own port. Pages still work; add that address to `connect-src` in development if you want hot updates.

## Limits

- Live components, `@route` loads and sessions need the Whippet Elysia plugin. In a Vite app, `render()` renders components without them.
- In a Vite app, images imported from templates are Vite's URLs, not Whippet [asset values](/guides/images-and-assets).
- With `vite: true`, page stylesheets, images and fonts are still made by Whippet, and `whippet dev` still bundles the push and navigation scripts with Bun.
- Templates reload the page instead of updating in place.
