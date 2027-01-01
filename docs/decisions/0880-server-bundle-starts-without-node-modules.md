# 0880: The server bundle starts without `node_modules`

**Status:** accepted, 2027-01-01. Fixes item 1 of [0875](0875-first-hour-findings.md) (a newcomer's first hour). No
syntax change, no new dependency, no changed `WHIPnnnn` code.

## The problem

For the `create-whippet` content template, `whippet build --preset vercel` wrote a function that exited at startup
with "Cannot find package 'oxc-parser'": a Vercel function holds the build but no `node_modules`, so every request
the static files did not answer (a 404, a query string) would have been a 500. The build only printed a warning,
whose advice (prerender the content) the template already followed. `whippet build` had the same problem for a
`dist/` copied without `node_modules`, as the Docker image's final stage is; it only ran there because Bun installs
a missing package on the fly when no `node_modules` folder is found, which needs the network and the registry.

The chain, as the new check prints it:

```text
.whippet/build/server.ts -> app/pages/blog/[slug].whip -> whippet-lang/src/content/index.ts
  -> whippet-lang/src/content/load.ts -> whippet-lang/src/compiler/markdown/index.ts
  -> whippet-lang/src/compiler/index.ts -> whippet-lang/src/compiler/ts.ts -> oxc-parser
```

`content("blog")` reads the collection at runtime, and `loadCollection` compiled each Markdown file for its
frontmatter, headings and word count. `compiler/markdown` imports `componentName` from `compiler/index`, which
brings the whole compiler, and the Markdown compiler needs `ts.ts` in any case: directive attributes hold code that
`parse/code.ts` checks with oxc. `registry.ts` already loaded `load.ts` with `import()`, but that does not help in a
bundle: `Bun.build` (without `splitting`) inlines the module and hoists a static `import` of an external package to
the top of the bundle, so the package is loaded when the bundle starts, whether or not the code runs.

## Decision

1. **Built servers read collections from the bundle.** Every Markdown file of the content directory is already
   compiled into the server bundle (decision 0160). Its module now also exports `words`, beside `frontmatter` and
   `headings`, and the built server records its bundled modules by path (`src/built-modules.ts`, filled by
   `registerBuiltModules`). `loadCollection` takes an entry's metadata from the bundled module when there is one,
   and compiles the file only otherwise (development, or a module without those exports). The Markdown compiler is
   imported inside that branch.
2. **The compiler's parser is loaded on first use in the server bundle.** `whippet build` resolves the compiler's
   `import ... from "oxc-parser"` to a small module (`lazyParserPlugin` in `cli/externals.ts`) that exports
   `parseSync` and `visitorKeys` and `require`s the package the first time either is used, under the name
   `externalsPlugin` would use (bare, or the path of whippet-lang's copy with isolated installs). Bun can `require`
   the ES module package. If it is missing, the error names it and says to compile at build time; the compiler
   reports it as a diagnostic at the piece of code, so a collection error carries it. So a bundle that contains
   the compiler starts anywhere, and only a compile at runtime needs the package. `compiler/ts.ts` stays its only
   importer in the source, with its static import: the package has no CommonJS entry, and Node before 22.12 (the
   VS Code language server, which `vscode-whippet` bundles for Node) cannot `require` it, so a lazy `require` in
   `ts.ts` itself broke that server.
3. **The Vercel build fails on packages the function cannot load at startup.** `runBuild` asks `Bun.build` for its
   metafile and walks the import graph from the entry (`cli/startup-imports.ts`): every external, non-built-in
   package reached by a static `import` is loaded at startup, whatever imports it. With `--preset vercel` each one
   is an error naming the package and the shortest chain of imports from the entry, the build exits with 1, and
   `.vercel/output/` is left as it was. A `require()` or `import()` of one is left alone: it only runs with its
   code. This replaces 0780's text search of the bundle, which only warned. Plain `whippet build` prints the same
   list as a `note:`, since a server usually has `node_modules`, but a `dist/`-only image does not.

## Not chosen

- **Copying the package into the function.** `oxc-parser` is a native package: the build machine has the binding
  of its own platform (Windows here), while Vercel runs Linux. It would have to download another platform's
  binding, and nothing in a built server should compile anyway.
- **A lazy `require` inside `compiler/ts.ts`.** Simplest, and `Bun.build` applies externals to it, but it broke the
  VS Code server under Node 22.8 (`ERR_REQUIRE_ESM`), as above.
- **`splitting` for the server bundle**, which keeps `import()` targets in chunks of their own: it changes the
  layout that `whippet build --compile`, the Vercel function and source maps rely on, and a static import anywhere
  in a chunk still loads the package when the chunk loads.
- **Moving `componentName` out of `compiler/index`.** It would shrink the Markdown compiler's graph, but directive
  attributes still reach `ts.ts`; with (1) the built server does not load the Markdown compiler at all.
- **Failing plain `whippet build` too.** Most servers run next to `node_modules`; a note is enough there.

## Checked

- Each `create-whippet` template (minimal, content, app) is built with `--preset vercel`, its function copied to a
  folder without `node_modules` and imported there with `bun --no-install`, as Vercel's launcher does: pages, a
  query string, the blog's pages and a 404 answer (`packages/create-whippet/test/projects.test.ts`). Without
  the lazy parser module, the content template's build fails with the chain above.
- A `prettier` import in a task fails the Vercel build with `prettier, imported by .whippet/build/server.ts ->
app/tasks/pretty.ts`; the metafile walk is unit tested (hoisting through `import()`, lazy loads, built-ins,
  scoped names).
- A bundle of the compiler starts without `oxc-parser`, reports the missing package when it compiles, and compiles
  where the package is found, bare or by its path.
- By hand: the content template's function in `oven/bun:1.4` with a read-only root and the function mounted
  read-only; `whippet build` of the same template, `dist/` copied to an empty folder and run with
  `bun --no-install dist/server.js`: the blog pages answer.
- Not checked: a real Vercel deployment, as for 0780.
