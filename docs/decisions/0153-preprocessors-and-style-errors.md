# 0153: Preprocessors, PostCSS and style errors

**Status:** accepted, 2026-12-30. Implements the preprocessor table and "errors map back to the `.whip` line" of
[0005](0005-styles-and-preprocessors.md).

## Where preprocessing runs

The compiler stays pure. `compile()` gains `CompileOptions.css`: the section after preprocessing, as plain CSS not
yet scoped. The loader (`src/styles/compile.ts`, called from `whippetPlugin`'s `onLoad`) parses the file when it has
a `@style` line, runs Sass (`compileString`, `syntax: "indented"` for `sass`, `url` and `loadPaths` at the template
so `@use "vars"` finds `_vars.scss` next to it) or Less (`render` with `filename` and `paths`), then PostCSS, and
passes the result. Without `css`, `compile()` uses a `css` section as written and reports any other language as
**WHIP3007**, so the docs build and other pure callers get a clear error instead of SCSS in the output.
`CompileResult.css` returns the final, scoped CSS for the build.

## Optional peer dependencies

`sass`, `less`, `postcss`, `@tailwindcss/postcss` and `tailwindcss` are optional peer dependencies of
`whippet-lang`. `loadPackage` resolves them from the project root first (`Bun.resolveSync`), then from Whippet's
own folder, and imports them only when a file needs one. A missing one is `MissingPackageError`, reported as
WHIP3007 at the `@style` line with `bun add -d <package>` as the suggestion. Their APIs are reached through small
runtime checks (`member`), not their type declarations, so Whippet type-checks without them installed.

## PostCSS

A `postcss.config.{ts,mts,js,mjs,cjs}` in the project root turns PostCSS on for every `@style` section and every
imported stylesheet, after Sass or Less and before scoping (so plugins such as Autoprefixer see plain CSS). The
default export is `{ plugins }`, as an array of plugin instances or an object of package names and options (each
imported from the project), or a function of `{ env }` returning that. `postcss-load-config` was not added: these
two forms cover the documented ones, and it would be one more dependency.

## Error mapping

Tool errors become `StyleError` with a 1-based line and column (Sass reports 0-based ones in `span.start`, Less a
1-based line and 0-based column, PostCSS 1-based both) and the file it happened in.

- In the template's own section: **WHIP3006** at that position, mapped through the section's `lineStarts`
  (`styleSpan`), so the code frame shows the `.whip` file.
- In a partial (`@use "bad"`): WHIP3006 on the `@style` line, the message ending with `(in _bad.scss:1)`.
- Errors of the scoping walk (0150) on a section that was not preprocessed are mapped to their exact position; on
  preprocessed CSS they go on the header, since the output's positions say nothing about the template.
- An imported stylesheet file fails the import with `Cannot compile app/theme.scss: app/theme.scss:3:5: message`.

## No interpolation: WHIP4002

Braces are CSS inside `@style`, so the compiler cannot treat `{x}` as interpolation, but it must not let an attempt
pass silently either. `findInterpolations` reports a brace pair on one line holding only a name, member access,
index or call (`{accent}`, `{theme.color}`, `{f(x)}`), outside strings and comments and not preceded by `#` or `@`
(Sass and Less interpolation). Such a block is never valid CSS. The analysis reports it as WHIP4002 (security
range: values in CSS are a known injection path, decision 0021), with `style:prop={...}` or a custom property as the
suggestion; the loader then skips the preprocessor, which would only add a second, confusing error.

`whippet check` reports WHIP4002 (it runs the analysis) but not WHIP3006 or WHIP3007, which need the loader.
