# 0336: An interactive one-click walkthrough, and islands on static sites

**Status:** accepted, 2026-12-30

The brief asks for "an interactive walkthrough of one click from browser to server and back". The page was static.

## Decision

- `apps/docs/app/components/OneClick.whip` is an island: `@client` state `step`, six steps (click, request, checks,
  action and render, answer, morph), Back and Next buttons, the place of each step (browser, network, server) marked
  with `aria-current="location"` as well as a border, and the step title in an `aria-live` line. Steps are shown
  with `show`, so the server renders step one and no script is needed to read it; the prose below keeps every
  detail. The step data is captured as two short lists rather than the whole step objects.
- `apps/docs/test/one-click.e2e.ts` serves the built `dist/public` as a static host would and steps through it with
  the mouse and the keyboard, failing on any 404.

## Two framework gaps it found

1. **`whippet build --static` did not write the browser runtime or client bundles.** Pages linked
   `/_whippet/runtime/<hash>.js` and `/_whippet/client/<hash>.js`, which only a server answers. `--static` now
   copies the runtime and its stylesheet, the client bundles and the navigation script from the staged build to the
   URLs pages link (`copyBrowserAssets` in `src/cli/static.ts`), and fails when a prerendered page links a browser
   file the site does not have (`missingBrowserAssets`). Islands and smooth navigation need no server, so a static
   site keeps them. Test: `test/deploy/static.test.ts`, "writes the runtime and client bundle an island links".
2. **A component used only from Markdown is not in the page's client bundle.** The bundle is the client modules
   reachable from the page's and layouts' static imports; a Markdown entry renders through `entry.load()`, which is
   not in that graph. The docs work around it: `app/pages/[...slug].whip` imports `OneClick.whip` without rendering
   it. Recorded as item 7 of [0283](0283-gaps-found-by-the-docs-migration.md).
