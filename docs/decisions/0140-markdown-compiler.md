# 0140: The Markdown compiler and its module

**Status:** accepted, 2026-12-30. Implements item 1 of [milestone 4](../plans/milestone-4.md) and the Markdown part
of [0004](0004-full-framework-scope.md).

## Decision

`compileMarkdown(source, { filename, id, highlight?, allowHtml? })` in `compiler/markdown/` compiles a `.md` file
to a module of the same shape as a compiled `.whip` file ([0003](0003-compiled-module-shape.md)): it imports
`whippet-lang/runtime` as `$w` and default-exports `$w.component({ name, id, render })`. It also exports
`frontmatter` (the YAML mapping without `imports`) and `headings` (`{ depth, text, id }[]`, document order). The
result returns the same data plus `words`, so collections can list files without importing them.

- **Props:** none (`Record<string, never>`), like a `.whip` file without `@props`. A page that needs data is a
  `.whip` file; Markdown is content.
- **Rendering happens at compile time.** The module holds static HTML strings; only `::Name` directives run at
  request time, as `$w.renderComponent` calls with `$ctx.context` passed on. A Markdown page costs one string
  concatenation per directive.
- **Frontmatter** is YAML between a `---` first line and the next `---` (or `...`) line, parsed with Bun's
  built-in `Bun.YAML.parse` (Bun 1.5), so no dependency is added. Values are written into the module as
  JavaScript literals, not JSON, because YAML allows `.inf`/`.nan`; `__proto__` keys become computed keys so the
  object keeps `Object.prototype`. A mapping that contains itself through an alias is WHIP6001. YAML dates stay
  strings, as `Bun.YAML` returns them; a collection schema with `t.Date()` decodes them (0144).
- **Positions:** `Bun.YAML` errors have no line. The compiler parses growing prefixes of the frontmatter and
  reports the first line at which parsing fails. That is exact for most errors (an unclosed flow list, a bad
  tab) and at worst points at the start of a multi-line construct that contains the error.
- **Purity:** the module reads no files. It calls `Bun.markdown` and `Bun.YAML` inside functions only, so
  importing the compiler under another runtime still works until Markdown is compiled.

## Why not `{expr}` in `.md` files

`{` is common in prose and code-heavy docs (`{ "a": 1 }`, `{name}` placeholders in explanations). Treating it
as interpolation would force escaping in ordinary writing, and a `.md` file has no props to interpolate. Data
goes through directive attributes, which are code: `::Badge(count={frontmatter.tags.length})`. Interpolation with
escaping belongs to `@markdown` blocks inside `.whip` files (milestone 4, item 2), where the template has data.

## Codes

6xxx is the Markdown range: WHIP6001 invalid frontmatter, WHIP6002 invalid component import, WHIP6003 invalid
directive, WHIP6004 component not imported, WHIP6005 template-only attribute in a directive, WHIP6006 highlighter
failed (warning), WHIP6007 unsafe URL (warning). Attribute syntax errors keep their template codes (WHIP1004,
WHIP2004, WHIP2005, WHIP3001), because the attribute parser is the template's.
