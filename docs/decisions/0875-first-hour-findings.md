# 0875: A newcomer's first hour: findings

**Status:** accepted, 2027-01-01. Item 2 of [0025](0025-dogfooding.md). No syntax change, no new dependency, no
changed `WHIPnnnn` code.

## What was done

Starting from an empty folder outside the repository, on Windows 11 (Git Bash and PowerShell, Bun 1.5.0) and again
in a Linux container (`oven/bun:1.5.0`), every step was followed exactly as written: the README's "Try it",
`create-whippet` with each template and option, the getting started page, the whole tutorial (every code block
typed as given, then driven in Chromium), the guide to adding Whippet to an existing Elysia app, and the local parts
of the deploying guide (`whippet build`, `whippet start`, a Docker image built and run, `--static`, and
`--preset vercel` without deploying). Common mistakes were made on purpose: a misspelled directive, a misspelled
name, three-space and tab indentation, an unclosed attribute list, a missing secret, a port in use, and state used
without `@client` or `@server`.

The core path works: from `git clone` to the finished live todo list takes a newcomer about 20 minutes, most of it
reading and typing the tutorial. The compiler's errors were good throughout (exact positions, code frames, "Did you
mean `@route`?"). The rough edges were around it: the steps that leave the repository, and what the CLI prints when
something outside a template goes wrong.

In the Linux container, the core path (install, docs site, `examples/site`, `create-whippet`, the dev server, every
tutorial step, a typo while it runs, `check`, `build`, `start`, a port in use and a missing secret) passed with the
fixes below and the same output as on Windows; it took 63 seconds of machine time. The platform differences are all
Windows-side: the shell syntax of the secret, Git's line endings, and `0.0.0.0` in the address printed.

## Fixed

| Severity | Finding                                                                                                                                                                                                                                                                                                  | Fix                                                                                                                                                                                                                                                                                                                         |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High     | Getting started said "install the workspace from a checkout" and then `bun server.ts` in a new folder, which cannot find `elysia`. Running `bun add` there without a `package.json` writes to the nearest parent folder's `package.json`, possibly the home folder's.                                    | The page now makes the folder, runs `bun init --yes` and `bun add elysia ../whippet/packages/whippet`, with the reason on the line.                                                                                                                                                                                         |
| High     | The existing-app guide's `sign-out.ts` said `app/sign-out.ts` while `server.ts` imports `./sign-out`; the guide never said to install the package, add a page or create `public/`; a missing `public/` stopped the app with a bare `ENOENT` from `realpathSync`.                                         | Four numbered steps before the example, the comment fixed, and `staticFiles` names the missing folder and the fix.                                                                                                                                                                                                          |
| High     | `bun dist/server.js` and `whippet start` on a port in use, or without `WHIPPET_SECRET`, printed Bun's error with several screens of the minified bundle above it; `whippet dev` printed a stack.                                                                                                         | `cli/startup-error.ts`: one line, such as `whippet start: port 3000 is already in use ... --port 3001 (or PORT=3001)`. `whippet dev` now listens before it starts the app process, so nothing is left running.                                                                                                              |
| Medium   | The README never said how to start a project of one's own before the packages are published.                                                                                                                                                                                                             | "Start your own project" under "Try it": `create-whippet --local`, and `bun install` again after pulling.                                                                                                                                                                                                                   |
| Medium   | A failed install without `--local` (always, today) said to create the project again with `--local`, but the folder then exists and is refused, and the printed next steps said `bun install`, which fails the same way.                                                                                  | It says to delete the folder and prints the complete command to copy, with the checkout's paths when it runs from one, and no next steps.                                                                                                                                                                                   |
| Medium   | The secret messages assume a POSIX shell: `WHIPPET_SECRET="$(openssl rand -hex 32)"` fails in PowerShell, which has no `openssl`. An empty secret said "secret: secret is 0 bytes".                                                                                                                      | An empty secret now asks whether `WHIPPET_SECRET` is set and where to put it, and every secret message also offers `bun -e "console.log(crypto.getRandomValues(new Uint8Array(32)).toHex())"`. The README shows the PowerShell form. `whippet dev` shows only the message of Whippet's own startup errors, not their stack. |
| Medium   | `Cannot find name 'nmae'` (TS2304) had no suggestion, although the README promises "Did you mean" for props; state used without its section had none either, and `on:click={open = !open}` without `@client` reported "Cannot assign to 'open' because it is a function", since `open` is `window.open`. | WHIP5001 keeps its code and message and gains a suggestion: the closest declared prop, load, state, fetch, store or action, or where to declare the name; for a browser global, to declare it under `@client`.                                                                                                              |
| Medium   | Forgetting the `@server` line under the imports gave "`@import` cannot have indented lines. Remove the indentation."                                                                                                                                                                                     | WHIP1003's help says that `state` (or `load`, `action`, ...) lines belong to a section and to put `@server` or `@client` above them.                                                                                                                                                                                        |
| Medium   | Docker: a project made with `--local` cannot be built into an image (the dependency is outside the build context), and nothing said so.                                                                                                                                                                  | The deploying guide shows how to pack the package into the project; `whippet init docker` says when the dependency points outside the project, and adds `--secret` to the build command it prints when the config prerenders. An image of the content starter was built this way and ran healthy.                           |
| Low      | The tutorial quoted the starter page as `load title = "Hello from %APP_NAME%"`.                                                                                                                                                                                                                          | Samples from `create-whippet/templates` are shown with the name filled in.                                                                                                                                                                                                                                                  |
| Low      | The `app` template tree on "Create a project" listed `signup.whip`, `login.whip` and a `db.ts` of the template before accounts.                                                                                                                                                                          | Rewritten from the template as it is.                                                                                                                                                                                                                                                                                       |
| Low      | `git commit` in a new project on Git for Windows printed an LF-to-CRLF warning for every file.                                                                                                                                                                                                           | Every project gets `.gitattributes` with `* text=auto eol=lf`, like this repository.                                                                                                                                                                                                                                        |
| Low      | `whippet start` printed `listening on http://0.0.0.0:3000/`, which Chrome on Windows refuses to open.                                                                                                                                                                                                    | It prints `localhost` for an all-interfaces address.                                                                                                                                                                                                                                                                        |
| Low      | The deploying guide's commands called `whippet check` and `whippet build` bare, which a shell does not find without a global install.                                                                                                                                                                    | `bun run check` and `bun run build`.                                                                                                                                                                                                                                                                                        |
| Low      | "1 stylesheets extracted"; Bun's "Blocked 1 postinstall" after the first `bun install` of the checkout.                                                                                                                                                                                                  | Singular fixed; the README says the blocked `@parcel/watcher` script is harmless (the package ships prebuilt binaries, and file watching works).                                                                                                                                                                            |

## Still open

1. **High: `--preset vercel` builds a function that cannot start for the content starter.** The function bundle
   imports `oxc-parser` at its top level (`compiler/ts.ts`, through the Markdown compiled on request), and a Vercel
   function has no `node_modules`. The build only warns, and its advice ("compile that content at build time, with
   prerendering") is already followed by the starter. Run from an empty folder, the function exits with "Cannot
   find package 'oxc-parser'", so on Vercel every request the static files do not answer (a 404, a query string)
   is a 500. Proposal: have the Vercel build fail instead of warn when the bundle imports a package it cannot ship,
   and load `oxc-parser` lazily (a `createRequire` inside `ts.ts`, which stays its only importer) so that only a
   request that really compiles Markdown needs it. Add the content starter to the Vercel tests. **Fixed by
   [0880](0880-server-bundle-starts-without-node-modules.md):** collections read the built modules, the server bundle
   loads `oxc-parser` on first use, and the Vercel build fails with the import chain; a lazy `require` inside `ts.ts`
   was tried and rejected, because Node before 22.12 cannot `require` the package.
2. **Medium: an unclosed attribute list points at the next line.** `p(class="a" {name}` followed by
   `div(onclick=...)` reports WHIP2004 "Separate attributes with a space" at the `(` of `div(`, because a list may
   span lines. Proposal: when WHIP2004 is reported on a later line than the list's `(`, say that the `(` of line N
   is still open. Only the wording changes. **Fixed by [0901](0901-open-attribute-list-named.md):** the message
   names the `(` and the code frame points at it, when the later line is indented no deeper than the `(`'s line.
3. **Medium: `state open = false` at the top level, without `@client`, is silently an element.** It renders
   `<state>open = false</state>`, and only uses of `open` elsewhere are reported. Proposal: a warning (a new
   WHIP3xxx code with a docs page) for a top-level element named `state`, `load` or `action` followed by `=` or
   `(`, suggesting the section. It touches what counts as markup, so it needs its own decision.
4. **Low: try it without cloning.** `create-whippet` could, when run from a checkout without `--local`, use that
   checkout by default (it can only fail otherwise). Left as is: the flag's meaning would change with publishing.
5. **Low: Bun version.** The brief, getting started and the tutorial say Bun 1.4.5 or later; the README says 1.5,
   and only 1.5.0 is tested. Proposal: test 1.4.5 once in CI or say 1.5 everywhere, with a note in the brief.
   **Fixed by [0905](0905-bun-version-stated-once.md):** 1.5.0 everywhere, the version CI pins.
6. **Low: `whippet start` prints `localhost:3000` inside a container**, whose port is mapped elsewhere. Harmless, but
   the Docker section could say which port to open. **Fixed by [0906](0906-start-in-a-container.md):** in a
   container it prints the container's address and the port to map, and the Docker section says so.

## Time

A newcomer with Bun installed, on a fast connection: clone and install, 1 minute; docs site and examples,
3 minutes; `create-whippet` and the dev server, 2 minutes; the tutorial, 12 to 15 minutes; the existing-app guide,
10 minutes; build, start, static and Vercel builds, 5 minutes; a Docker image, 10 minutes. About 45 minutes for
everything, 20 for the core path. Before these fixes, getting started, the existing-app guide and Docker each
ended in an error with no way forward in the docs, and cost a newcomer 10 to 20 minutes each, or the afternoon.
