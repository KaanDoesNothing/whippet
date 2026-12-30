# 0233: Diagnostics in the editor

**Status:** accepted, 2026-12-30

## Decision

- An open `.whip` file shows what `whippet check` would print for it: parser and analysis diagnostics, then the
  TypeScript errors of its shadow, mapped and worded by `mapShadowDiagnostic` (decision 0054). A file with parse
  errors gets no type errors, as in decision 0053.
- Each diagnostic has `source: "whippet"`, `code: "WHIPnnnn"` and a `codeDescription.href` to the code's page on
  the docs site, `<docsUrl>/errors/whipnnnn` (the docs build's path for error pages). The suggestion, when there is
  one, follows the message on its own line, since the protocol has no field for it.
- `docsUrl` is the setting `whippet.docsUrl`. The default is `http://localhost:4321`, the site `bun run docs:dev`
  serves from a checkout. The docs are not deployed anywhere, and a made-up public address would be a dead link.
- Style errors (WHIP3006, WHIP3007, which need the preprocessors) and `@markdown` block errors come from `compile`,
  not from the checker, and are not shown in the editor yet.

## Settings

Settings are pulled with `workspace/configuration` from clients that support it, the protocol's current model
(`synchronize.configurationSection` is deprecated in `vscode-languageclient`). The client also passes them as
initialization options, so the first pass already uses them.
