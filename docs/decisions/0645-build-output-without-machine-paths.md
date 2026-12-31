# 0645: Built files never show the build machine's folders

**Status:** accepted, 2026-12-31. Found by CI on Linux, where a test failed because `dist/server.js` contained the
temporary project's absolute path.

## Problem

`whippet build` bundles the server with `Bun.build`, which writes a comment before every module with its path
relative to the folder the build ran from. A build run from elsewhere (CI, a monorepo root, a temporary folder)
therefore put paths such as `../../../AppData/Local/Temp/my-app/app/pages/index.whip` into the bundle, and the
linked source map carried absolute paths in its `sources` and in the text of generated modules. Deployed, both tell
anyone who can fetch them how the build machine is laid out. On Windows the existing test missed it because it
searched for forward-slash paths.

## Decision

- The server bundle is built with `minify: { whitespace: true, syntax: true, identifiers: false }`. Dropping
  whitespace drops those comments; identifiers keep their names so stack traces stay readable, and the linked source
  map still points errors at the source.
- After bundling, `relativizeSourceMap` rewrites every `sources` entry relative to the project. Files outside it
  keep only the path from their `node_modules` or `packages` folder on (else the file name); virtual modules keep
  their `namespace:` prefix. `sourcesContent` becomes nulls (Bun's own reader needs one entry per source), because
  generated modules import framework files by absolute path.
- Asset names split paths on both `/` and `\` whatever the OS, so a Windows path names the same file on Linux.
- The build test now checks both `server.js` and `server.js.map` for the project's folder name and path.
