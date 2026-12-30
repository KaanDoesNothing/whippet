# 0031: Bun loader and build plugin

**Status:** accepted, 2026-12-30.

## One plugin for runtime and build

`whippetPlugin(options)` from `whippet-lang/bun` returns a `BunPlugin`. At runtime it is registered with
`Bun.plugin()` from a preload script; for production it goes into `Bun.build({ plugins })`. Its `onLoad` reads the
file, calls `compile()`, and returns the code with `loader: "ts"` (the output is TypeScript, decision 0020). Nothing is cached between loads.

Registration: `packages/whippet/src/register.ts` calls `plugin(whippetPlugin())`. The root `bunfig.toml` lists
it under both `preload` and `[test] preload`, because `bun test` ignores the top-level list. The admin example
has its own `bunfig.toml` and `preload.ts` for runs from its folder, written the way an application would.

## Component ids

The id is the path relative to `root` without `.whip`, with `/` separators on every platform. `root` defaults to
the working directory when the plugin is created, so `bun examples/admin/server.ts` from the repository gives
`examples/admin/views/Login`, as decision 0003 shows. Files outside `root` (or on another Windows drive) are an
error rather than an id with `..`, so ids never leak absolute paths.

## Errors

Any diagnostic with severity `error` throws `WhippetCompileError`, whose message lists every error as
`file:line:column severity code: message`, a code frame with one line of context, carets under the span, and the
suggestion. Warnings are printed with `console.warn`. A throw works in both places: at runtime it rejects the
import, and in `Bun.build` it becomes a build log entry. `formatDiagnostic` lives in `bun.ts` for now; it should
move to `compiler/diagnostics.ts` when that module gets the shared code-frame printer.

## The runtime import resolves to the plugin's own runtime

Compiled code imports `whippet-lang/runtime` (decision 0003). For importers ending in `.whip`, the plugin's
`onResolve` maps it to `src/server/runtime.ts` next to the compiler that produced the code. The runtime then
always matches the compiler, and `.whip` files compile even where `whippet-lang` is not resolvable from their
folder. Other importers are left to Bun.

## `bun --hot` does not watch `.whip` files

Bun 1.5.0 (tested on Windows) does not add files loaded through a plugin's `onLoad` to the `--hot` or `--watch`
watcher: editing an imported `.whip` file does not reload, editing the importing `.ts` file does. Bun has no plugin
API to add watched files. Options: (a) wait for Bun; (b) in hot mode, `fs.watch` each loaded `.whip` file and touch
the nearest non-`.whip` importer (recorded in `onResolve`) so Bun reloads; (c) `whippet dev` runs its own
watcher and restarts. (b) changes file times of user sources.

**Decision:** (c). `whippet dev` (framework core, milestone 3, decision 0004) owns the file watcher: it
watches `.whip`, `.md` and style files, and restarts the server or reloads the page on change. Option (b)
would rewrite the modification times of user sources behind their back, and option (a) has no date. Until
milestone 3, the docs say plainly that `bun --hot` reloads on `.ts` changes only. If Bun adds a plugin API
for watched files, the loader adopts it and this limitation goes away.

**Update (milestone 3):** `whippet dev` exists now (decision [0120](0120-dev-server-process-model.md)): it watches
`.whip` files and everything else in the project, restarts the app in a fresh process and reloads open pages. Use it
instead of `bun --hot`. `bun --hot` still reloads on `.ts` changes only, which matters for an existing Elysia app
that runs its own `server.ts` and is not started by `whippet dev`: it must be restarted after a `.whip` file changes
(the drop-in guide says so).
