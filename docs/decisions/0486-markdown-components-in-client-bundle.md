# 0486: Components used only from Markdown reach the client bundle

**Status:** accepted, 2026-12-30. Closes item 7 of [0283](0283-gaps-found-by-the-docs-migration.md).

## Decision

`renderComponent`, which compiled templates call for every component call, records the component in the page
render's store (`noteRendered`). `renderWithHead` asks the client bundle for the static roots plus the components
rendered this way, so a Markdown entry rendered from `entry.load()` and the components its `::Name` lines use are in
the page's bundle. Reachability is computed as before (`reachableIds`), so a component reached twice counts once.

In a production build the per-page bundles come from the static graph; a page whose components are not one of the
precomputed sets gets the build's `all` bundle, which holds every client module. That is correct, if larger. The docs
site no longer imports the walkthrough island in `app/pages/[...slug].whip`.

## Tests

`packages/whippet/test/server/missing-head.test.ts` (rendered by value). The docs' `one-click.e2e.ts` covers the
built site; it needs `bun run docs:build` first.
