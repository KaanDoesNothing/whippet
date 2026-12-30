# 0300: `whippet build --compile`: one executable per build

**Status:** accepted, 2026-12-30. Item 7 of [after milestone 9](../plans/after-milestone-9.md).

## Decision

`whippet build --compile [--target <t>]` runs the usual build (0122, with prerendering and precompressed files when
asked) and then compiles **`dist/server.js` itself** into `dist/server` (`dist/server.exe` for Windows) with
`Bun.build({ compile })`, Bun 1.5.0's single-file executables. Every other file of `dist/` is embedded with
`compile.assets`: `public/` (copied files, prerendered pages, sitemap, `.br`/`.zst`/`.gz` variants), the extracted
stylesheets and the browser runtime under `_whippet/`, the config and the template placeholders the router reads.
Bun puts each asset at the executable's root under its own name, which is where the bundle's `import.meta.dir`
points, so the layout of `dist/` is kept. A manifest of the embedded files goes in too (0301).

- Compiling the same `server.js` that `whippet start` runs and that the prerender pass used means the executable
  cannot differ from the tested build. Templates are not compiled a second time.
- `--target` takes Bun's targets (`bun-linux-x64`, `bun-linux-arm64`, the `-musl` variants, `bun-windows-x64`,
  `bun-windows-arm64`, `bun-darwin-x64`, `bun-darwin-arm64`). Bun downloads the runtime for another platform at
  build time; only the host target is tested.
- `autoloadBunfig`, `autoloadTsconfig` and `autoloadPackageJson` are off: a project's `bunfig.toml` preloads the
  `.whip` loader for development, which the executable must not try to load from its working folder. `.env`
  loading stays on, as for `bun dist/server.js`.
- The executable reads `PORT`, `HOST`, `WHIPPET_SECRET` and the rest of the environment like `whippet start`, and
  stops gracefully on SIGTERM and SIGINT (0304). `NODE_ENV` becomes `production` when it is unset (0122).
- `oxc-parser`, `typescript`, `prettier` and `prettier-plugin-whippet` stay external as in the bundle; nothing in
  the server loads them.
- If compiling fails, the rest of the build stays in place and the command exits with 1.

## Alternatives

- **A second bundle from the generated entry** with `compile` set: would compile every template again and could
  drift from the prerendered output.
- **`with { type: "file" }` imports** for each file in a generated entry: works, but renames files with a hash
  (`--asset-naming`) and needs a lookup table for every path the router and the static file handler use.
  `compile.assets` keeps names and folders.

## Gaps

- Cross-compiled executables are not run in tests (no other platform here).
- The executable is about 160 MB on Windows, mostly the Bun runtime. `--minify`, `--bytecode` and `--aot` are not
  used; they can be measured later.
