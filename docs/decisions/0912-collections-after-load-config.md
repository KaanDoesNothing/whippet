# 0912: Collections are configured by loadConfig

**Status:** accepted, 2027-01-01. Found by the magazine (0910).

`content("articles")` reads the collection options that the `whippet()` plugin records when the app is created. A
script or a unit test that only calls `loadConfig(root)`, such as the magazine's test of its feeds, never creates the
app, so `content()` ran with no options: no schema, so no validation and no decoding, and no sort. Its type still
promised the decoded data, so `entry.data.date.toUTCString()` type-checked and failed at runtime with "not a
function": the date was the frontmatter's string.

`loadConfig(root)` now records the config's `content` and `markdown` options for `content()`, with the same root the
plugin uses. Creating the app records them again, unchanged. Code that never loads the config keeps the old
behaviour, which is what `content(name, options)` is for.

The same script then built its feed's links with `siteUrl()`, which answered `http://localhost:3000/...` because
only the plugin recorded `site.url` ([0902](0902-site-url-outside-requests.md) treats a script as development).
`loadConfig` now records `site.url` too, when the config has one, with the config's `production` (default
`false`). Without `site.url` nothing changes.

- Test: `packages/whippet/test/content/content.test.ts` loads a small project, reads a `t.Date()` as a `Date` and
  builds a link from `site.url`.
- Docs: the Markdown guide says scripts and tests call `loadConfig(root)` before `content()`.
