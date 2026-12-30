# 0114: `whippet.config.ts`, `loadConfig` and `createApp`

**Status:** accepted, 2026-12-30. Implements decision 4 of [0004](0004-full-framework-scope.md).

## Config

`whippet-lang/config` exports `defineConfig(options)`, which returns its argument typed as `WhippetConfig`, an alias
of the plugin's `WhippetOptions`. One schema: the plugin gained `pages`, `public` and `root`, and the config file
uses the same names.

`loadConfig(root)` imports `whippet.config.ts`, or `whippet.config.js`, from `root` and returns its default export.
A default export that is not an object with `secret` is a `TypeError` naming the file. **Without a config file**
it returns `{ secret: Bun.env.WHIPPET_SECRET ?? "" }`, so a bare project runs when the variable is set, and the
plugin's own check stops startup with a clear message when it is not. No secret is ever generated: a generated
one would silently log everyone out on each restart.

## `createApp`

`whippet-lang/app` exports `createApp(config, { root, dev? })`, which `whippet dev`, `build` and `start` use:

- `root` of the plugin is `config.root` resolved against `options.root`;
- `pages` defaults to `app/pages` and `public` to `public` when those directories exist, unless the config names them;
- `production` defaults to `!dev`, unless the config sets it.

It returns `Promise<AnyElysia>` rather than `Promise<Elysia>`: the instance carries the plugin's resolved context
in its type, which is not assignable to a bare `Elysia` under `exactOptionalPropertyTypes`. It does not register
the `.whip` loader (the CLI or a `bunfig.toml` preload does) and does not apply `app/server.ts` (0121).

## Examples

`examples/site` is a fresh project (config, `app/pages`, `public/`), `examples/dropin` an existing Elysia app with
its own JSON route that does `.use(whippet({ ...config, root: import.meta.dir, pages: "../site/app/pages",
public: "../site/public" }))`. One test suite sends the same requests to both and expects identical status,
headers and bodies. Each has its own `tsconfig.json` (the site augments `Session`), excluded from the root
project and type-checked by `bun run typecheck`, which also runs `whippet check examples/site`.
