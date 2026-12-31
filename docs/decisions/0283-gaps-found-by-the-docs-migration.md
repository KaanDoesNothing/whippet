# 0283: Gaps the docs migration found

**Status:** open, 2026-12-30. These are things the docs site ([0281](0281-docs-site-as-a-whippet-project.md)) needs
that the framework does not do yet, with what the docs do meanwhile. None of them is hidden in the build: each
workaround in `apps/docs` has a comment that points here.

1. **A project's own browser scripts.** The site's search, copy buttons and theme toggle are TypeScript files in
   `apps/docs/client`. No step bundles a project's own scripts: the `@client` work of milestone 6 covers component
   state, not site scripts. So `lib/client.ts` bundles them into `public/` (git-ignored) before `whippet dev` and
   `whippet build` run. A change to them during `docs:dev` needs a restart.
2. **Files made from the rendered pages.** After `whippet build`, `lib/finish.ts` makes the Markdown copies,
   `llms.txt` and `search.json` from the built HTML. They cannot be routes: prerendering only writes HTML, and
   `--static` refuses `app/server.ts`. Under `docs:dev` they are missing, so the search box finds nothing and "View as
   Markdown" is a 404 until `docs:build` runs. A build hook, or prerendering non-HTML routes, would close this gap.
3. **A static site still needs a secret.** `whippet()` refuses to start without one, even when nothing is signed.
   The docs config uses a random secret per process.
4. **`PageInfo.headings` is empty for `.whip` pages.** A layout cannot list a generated page's headings, so the docs
   frame is a component that pages render (0281), not part of the layout.
5. **No explicit heading ids in Markdown** ([0142](0142-heading-ids.md)). The converted pages use the GitHub-style
   ids, so anchors of headings with punctuation changed.
6. **Content is compiled twice.** At runtime, `content()` compiles every entry for its frontmatter
   ([0163](0163-collections-in-the-config.md)), although the bundle has already compiled them. A build-time manifest
   would remove the runtime compile, and with it `oxc-parser`, from the built server
   ([0282](0282-externals-in-isolated-installs.md)).
7. **Components used only from Markdown are not in the page's client bundle** (found by
   [0336](0336-interactive-walkthrough-and-static-islands.md)). The bundle holds the client modules reachable from the
   page's and layouts' static imports, and a Markdown entry renders through `entry.load()`. `app/pages/[...slug].whip`
   imports the walkthrough island without rendering it, so its module is in the bundle.

Item 7 is closed by [0486](0486-markdown-components-in-client-bundle.md).
