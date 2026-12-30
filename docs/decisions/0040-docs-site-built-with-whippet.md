# 0040: The docs site is built with Whippet, not VitePress

**Status:** accepted, 2026-12-30. Supersedes the brief's "Docs: VitePress" choice.

## Decision

The user asked for the documentation site to be written in Whippet itself. VitePress was planned but never
installed; it is not a dependency.

- Pages and the layout are `.whip` files under `apps/docs/src`, using only the static milestone 1 language.
- `apps/docs/build.ts` loads them through `whippet-lang/bun`, renders each with the component's public
  `render()`, and writes `dist/*.html`, a Markdown copy of each page, `llms.txt` and a search index.
- Every code sample is a file under `apps/docs/src/samples`. The build compiles each one, renders the ones
  whose output is shown, and checks that each error example reports its code. A disagreement fails the build.
- If `compile()` throws, the build stops with "compiler not ready" instead of producing anything.
- Search, copy buttons and the theme toggle are one small hand-written site script (`apps/docs/client`),
  bundled by `Bun.build`. It is site code, not Whippet's browser runtime, and pages work without it.
- `docs:dev` builds, serves `dist/` with `Bun.serve` and rebuilds in a fresh process when a file changes.

## Why

The site is the largest real use of the language before milestone 5, so writing it in Whippet finds gaps early.
It also drops VitePress and its Vue and Vite dependency tree.

## Consequences

- No Markdown pages yet. `apps/docs/lib/site.ts` maps each URL to a source file, so pages can move to Markdown
  when the framework milestone adds it (decision 0004) without changing the build's outputs.
- The search is a plain word match over a JSON index. Good enough for some 30 pages; revisit when it is not.
  (Revisited in decision 0086: headings and sections are indexed, still without a library.)
- Edit links need a repository URL in `WHIPPET_DOCS_EDIT_BASE`, because there is no public repository yet.
  (Superseded by decision 0085: the public repository is the default, and the variable only overrides it.)
