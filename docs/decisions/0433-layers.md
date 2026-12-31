# 0433: Layers: `extends`

**Status:** accepted, 2026-12-30. Implements the layer half of item 3 of [0013](0013-nuxt-parity-scope.md).

## Resolution

`extends: string | string[]` lists folders (starting with `.` or absolute, relative to the extending config) or
package names (the folder of `<name>/package.json`, resolved from the extending layer). The order is **base first,
project last, later wins**. Inside `extends` a later entry wins over an earlier one, and a layer's own `extends`
come before it. A layer reached twice is kept at its first place; a cycle is an error. Missing folders and packages,
entries that are not strings, and a config file without an object as default export stop startup with
`whippet: extends: ...`.

Later-wins matches every other list in Whippet (route sources, `modules`, `head`). We believe Nuxt gives earlier
`extends` entries priority; Whippet keeps its own rule consistent instead (Nuxt's guide pages could not be re-read).

## Merge

Plain objects merge key by key, the later layer winning. Arrays and every other value are replaced whole: a
project's `i18n.locales` replaces the base's, because concatenating would make removing an entry impossible.
Exceptions:

- `head` and `modules` add up, base first;
- `pages`, `api`, `middleware` and `public` become lists of every layer's folders (its own option, relative to it,
  or the conventional folder when it exists), merged by path (0431);
- `secret` and `context` come from the project only, so a base cannot swap the signing key;
- `root` and `extends` of a layer are ignored. A layer's config needs no `secret`.

## Files

`app/pages`, `app/api`, `app/middleware`, `app/components` and `public` of each layer are merged. `app/server.ts`
is the project's, else the highest layer's: one file, not a chain, because Elysia routes registered twice conflict.

The `.whip` loader needs a project-relative path for component ids and the `pages/` rule of `@route`. A layer's file
outside the project is named `.whippet/layers/<n>/...`, the same path it has in a build (0437).

## Gaps

`app/locales`, `app/content` and `app/tasks` come from the project only. `.md` pages of a layer are not found by the
build's `marked` prerender mode. `whippet build --static` checks only the project's own pages for coverage.

Closed by [0484](0484-layer-folders.md).
