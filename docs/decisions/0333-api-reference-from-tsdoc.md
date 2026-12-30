# 0333: API and options reference generated from TSDoc

**Status:** accepted, 2026-12-30

The brief: "API reference is generated from TSDoc" and "the full plugin API". There was no API page.

## Decision

- `apps/docs/lib/api-docs.ts` uses the TypeScript compiler API (`typescript`, already a root dev dependency, so no
  new dependency) with the repository's `tsconfig.json`. It builds one program over the public entry points, read
  from `packages/whippet/package.json` `exports` (`lib/api-pages.ts`), leaving out `./runtime` (internal, decision 0003) and `./register` (no exports).
- For each export it records the kind, the declaration (function signatures without bodies, interfaces and type
  aliases as written, `const` with its type), the TSDoc text and each `@example`. An export without TSDoc fails the
  build. The first run found one: `DiagnosticCode`, which now has TSDoc.
- `optionsReference()` walks `ContextOptions` and `BaseOptions` of `whippet-lang/elysia` (what `whippet.config.ts`
  exports), with each option's declared type and TSDoc, and expands options whose type is one of the package's own
  interfaces (`live`, `session`, `securityHeaders`, `http`, `markdown`, `content`, `prerender`, `site`, `i18n`), two
  levels deep.
- Pages: `/reference/api` (index), `/reference/api/<entry>` (one per entry point, nested under the index in the
  sidebar, added automatically for a new entry point), and `/reference/options`. `lib/api-data.ts` imports the
  generator at runtime, like the samples (0281), so the TypeScript compiler is not bundled into the built server.
  TSDoc becomes HTML by escaping and turning `code`, `**bold**`, `{@link X}` and `- ` lists into elements; nothing
  else is interpreted.

## Consequences

- The docs build takes about five seconds longer, for the program.
- The brief also asks that every public export has an `@example`. About 35 exports (mostly types, such as
  `CompileOptions` or `ContentEntry`) have none. The generator does not fail on that yet; see 0339.
- `guides/configuration` stays the task-oriented page; `/reference/options` is the complete list.
