# Milestone 4 plan: Markdown and styles

**Build** (decisions 0004 and 0005): `.md` pages and imports, frontmatter schemas, `@markdown`, `::Component`,
collections, prerendering, Tailwind, SCSS, Sass, Less and PostCSS, and the `@style` section.
**Done when:** the docs site is rebuilt as Markdown content and prerendered.

## Scope

1. **Markdown compiler** (`compiler/markdown/`, pure): `.md` source with YAML frontmatter compiles to the same
   component module shape as a `.whip` file (decision 0003). Rendering uses `Bun.markdown`. Headings get ids and
   a table of contents; code fences are highlighted at build time through a pluggable highlighter. Raw HTML is
   off by default. `::Name(attrs)` lines (and the block form with indented Markdown as children) call
   components imported in frontmatter `imports:` (decide and record the import syntax). Interpolation in
   Markdown is escaped.
2. **`@markdown` blocks** in `.whip` files, with escaped `{expr}` interpolation, parsed like `p.` text blocks.
3. **Content collections:** `content("blog")` returns typed, sorted entries (frontmatter validated against a `t`
   schema from the config, slug, reading time, headings). `.md` files under `app/pages/` are routes.
4. **Prerendering:** `whippet build --prerender` (and `prerender: true` per page or in the config) writes static
   HTML for routes without dynamic parameters, plus the dynamic ones a page lists through an `entries` export.
5. **`@style`:** `@style [css|scss|sass|less] [global]`, scoped by default with a per-component attribute,
   extracted at build time into one stylesheet per page and linked through `@whippetHead`. Preprocessors are
   optional peer dependencies loaded on demand; their errors map back to the `.whip` line. `scoped` is an
   error that suggests removing it. No interpolation inside styles.
6. **Stylesheet imports and Tailwind:** imported `.css`, `.scss`, `.less` files and `tailwind: true` in the
   config, scanning `.whip` and `.md` files.
7. **Docs site:** its prose pages move to Markdown content under `apps/docs/content`, the site is built with
   `whippet build --prerender`, and its build script shrinks accordingly. Guides for Markdown, content
   collections, styles and prerendering.
