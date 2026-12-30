---
title: The whippet command
description: "whippet dev, build, start, check, types and fmt: options, exit codes and environment variables."
imports:
  Snippet: ../../../components/Snippet.whip
---

The `whippet` command comes with `whippet-lang`. Run it from a project folder, or point it at one with `--root`.

::Snippet(file="framework/cli.sh")

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success. For `dev` and `start`: stopped with Ctrl+C or SIGTERM. |
| `1` | The command found errors: templates that do not compile or type-check, unformatted files with `fmt --check`, a failed build, or nothing to start. |
| `2` | A usage problem: an unknown command or option, a missing folder or `tsconfig.json`, or TypeScript or Prettier not installed. `whippet` without a command prints the usage and exits with 2; `whippet --help` exits with 0. |

## whippet dev

`whippet dev [--port <n>] [--root <dir>]`

Serves the project on `http://localhost:3000`, rebuilds when a file changes and reloads the open pages.

- `--port` overrides the `PORT` variable; the default is 3000. It listens on `localhost` only.
- It watches templates, Markdown, TypeScript, JavaScript, JSON, CSS and `public/`, but not `node_modules`, `dist`, `.whippet` or folders starting with a dot. A burst of changes causes one rebuild.
- Each rebuild starts the app in a fresh process with `NODE_ENV=development`, so the new code always runs and nothing is left over from the previous version. Requests during a rebuild are answered by the previous version.
- When a template does not compile or the app fails to start, pages show an overlay with each error and its code frame. It goes away by itself after the next successful rebuild.

## whippet build

`whippet build [--prerender] [--compile [--target <t>] | --static] [--root <dir>]`

Bundles the project into `dist/`: every template, `whippet.config.ts` and `app/server.ts` into `dist/server.js`, and a copy of `public/`. A template with errors fails the build, and `dist/` is only replaced by a build that succeeded. See [deploying](/guides/deploying).

- `--prerender` also writes every page that can be prerendered as static HTML.
- `--compile` also compiles `dist/server` (`server.exe` on Windows), one executable with the whole build inside; `--target` picks another platform, such as `bun-linux-x64`.
- `--static` writes only `dist/public`, every page prerendered, and fails with a list of the files that need a server.

## whippet init docker

`whippet init docker [--force] [--root <dir>]`

Writes a `Dockerfile` and a `.dockerignore` for the project. Existing files are kept unless `--force` is given. See [Docker](/guides/deploying#docker).

## whippet start

`whippet start [--port <n>] [--root <dir>]`

Runs `dist/server.js` with `NODE_ENV=production`. It listens on `PORT` (default 3000) and `HOST` (default `0.0.0.0`, all interfaces); `--port` overrides `PORT`. Without a build it exits with 1. `bun dist/server.js` does the same without the CLI.

## whippet check

`whippet check [-p <tsconfig.json>] [paths...]`

Compiles and type-checks every .whip file and the TypeScript around it, using the nearest `tsconfig.json` (or the one given with `-p`). Exits with 1 when there is an error; warnings alone exit with 0. When the project's `rootDirs` include `.whippet/types`, it also writes typed declarations. See [whippet check](/tooling/check). Needs `typescript`.

## whippet types

`whippet types [-p <tsconfig.json>] [paths...]`

Writes a `.d.whip.ts` declaration for every .whip file into `.whippet/types`, so TypeScript files that import templates get their exact props. Run it before `tsc` when you run `tsc` on its own. Needs `typescript`.

## whippet fmt

`whippet fmt [--check] [paths...]`

Formats .whip files in place, or with `--check` only reports the ones that are not formatted. Without paths it formats the current folder. Needs `prettier`. See [formatting](/tooling/format).

## Environment variables

| Variable | Used by | Meaning |
| --- | --- | --- |
| `WHIPPET_SECRET` | `dev`, `start` | The secret when there is no config file, and in the config files of the examples |
| `PORT` | `dev`, `start` | The port, default 3000 |
| `HOST` | `start` | The address to listen on, default `0.0.0.0` |
| `NODE_ENV` | `dev`, `start` | Set for the app: `development` by `dev`, `production` by `start` |
