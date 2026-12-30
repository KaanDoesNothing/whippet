# 0224: How the starter is tested

**Status:** accepted, 2026-12-30.

- **Unit tests** (`args`, `prompts`, `generate`, `cli`): flags and their errors, prompts with scripted answers
  (including repeated questions), every template generated into the OS temp folder with the name substituted
  everywhere, `.env` and `.gitignore`, `--tailwind` and `--local`, refusal of non-empty folders, and `main` with a
  recording command runner for install, git and their failures. No process is started.
- **End-to-end** (`test/projects.test.ts`): each template is created through `main` with `--local` and
  `--no-install` in a temp folder, installed with `bun install --prefer-offline` (0222), then:
  - `bun run check` (`whippet check`) must report no problems;
  - `bun run build`, or `whippet build --prerender` for the content site (which also checks the prerendered files
    and the Tailwind stylesheet);
  - `whippet start` on a free port of `127.0.0.1`, with real `fetch` requests: pages, 404s, and for the app sign
    up, a duplicate address, the guarded page with and without a session, adding a note (escaped), wrong and right
    passwords, and sign-out that revokes the old cookie in SQLite.

  The server is killed in a `finally`, and the temp folder removed after the file. The three projects run
  concurrently (`test.concurrent`); the file takes about 12 seconds on the Windows test machine, most of it
  `whippet check` and the builds.

- The templates themselves are also linted, formatted and type-checked in place (0221).
