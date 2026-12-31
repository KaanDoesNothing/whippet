# 0437: `whippet build` with layers and modules

**Status:** accepted, 2026-12-30. Extends [0122](0122-build-output-and-start.md).

## The problem

The build bundles files by project path and writes placeholders there, and the built app finds its pages on disk. A
layer outside the project has no project path, and its folder is not shipped. Module code is bundled too, and in a
bundle `import.meta.dir` is the bundle's folder (checked with Bun 1.5.0), so a module naming
`join(import.meta.dir, "beacon.ts")` would name the wrong file when the built app starts.

## Decision

- A layer's file gets the output path `.whippet/layers/<n>/<path in the layer>`. A file or folder a module named
  gets `.whippet/modules/<i>/<name>`, where `<i>` counts everything modules named, in order. `builtFiles` lists them
  with their sources and `bundledFiles` adds them. The entry's imports, the placeholders and the `@server` checks
  read each source through `builtSource`. Layer and module public folders are copied to their output paths.
- Two manifests go into the output: `.whippet/built-layers.json` (the layer folders) and
  `.whippet/built-modules.json` (the module name and output path of each named file, in order). In a build's output,
  `resolveLayers` reads the first instead of `extends`, and the module host answers each `addPagesDir`, `addPage`,
  `addApiRoute`, `addMiddleware` and `addPublicDir` call with the next recorded path of that module, ignoring the
  path given. A module must therefore name the same files in the same order on every run. One that names an
  unrecorded file stops with `whippet: modules: <name> named a file the build did not record. Run whippet build
again.`
- Module files given by path in `modules` are bundled at their project or layer path. A file outside the project and
  its layers cannot be built, and the error names it.
- The style manifest keys a layer's page by the same `.whippet/layers/...` path (`layerProjectPath`).

`whippet build --compile` embeds `dist/` as it is, and `--static` builds through `runBuild`, so both work unchanged.
