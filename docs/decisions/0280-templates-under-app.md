# 0280: `whippet build` and `whippet dev` compile the templates under `app/`

**Status:** accepted, 2026-12-30. Amends [0122](0122-build-output-and-start.md) ("the entry imports every `.whip`
file of the project") and [0120](0120-dev-server-process-model.md) (the dev process imports every `.whip` file).
Found while moving the docs site onto the framework ([0281](0281-docs-site-as-a-whippet-project.md)).

## The problem

Both commands walked the whole project for `.whip` files. A project that keeps templates which are not part of the
app, such as test fixtures or the docs' error samples, which fail to compile on purpose, could not be built: every
one of them was bundled, and one broken fixture failed the build and kept `whippet dev` behind the overlay.

## Decision

- `whippet build` bundles the `.whip` files under `app/` and under the `pages` folder when the config moves it
  (`ProjectSettings.pages`, read by `settingsOf`), plus, as before, Markdown under `app/` and the content directory,
  the config, `app/server.ts`, server routes and middleware.
- `whippet dev` imports the `.whip` and `.md` files under `app/` before it starts, to show compile errors first.
- A template elsewhere that a page imports is still compiled: the bundler follows imports, and in development its
  compile error appears when the app imports the page, through the same overlay.

Markdown already followed this rule (0160); templates now do too. Placeholders are only needed for files the
framework loads by path, which all live under the pages folder.

## Tests

`test/cli/build.test.ts` ("leaves out templates outside app/ and the pages folder") and
`test/cli/dev-child.test.ts` (a broken `samples/broken.whip` is not imported).
