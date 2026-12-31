# 0430: `defineModule()` and `modules` in the config

**Status:** accepted, 2026-12-30. Implements the module half of item 3 of [0013](0013-nuxt-parity-scope.md).

## Decision

- `whippet-lang/modules` exports `defineModule({ meta: { name, configKey? }, defaults?, setup(options, whippet) })`.
  It returns the definition frozen and **callable with options**: `modules: [analytics, analytics({ id })]`. A
  module is a function of the project; nothing runs until startup.
- `modules` (a config key in [the conventions](../conventions.md)) lists, in run order: modules, modules with
  options, or paths of files that default-export one (`"./modules/x.ts"` or `["./modules/x.ts", options]`), relative
  to the config file. Strings must be paths: a package is imported in the config, which keeps it typed and bundled.
- Options are `defaults` (an object, or a function of the host), then `config[meta.configKey]`, then the inline
  options; plain objects merge and the later one wins (the merge of 0433). `ModuleConfig` in `whippet-lang/modules`
  is an empty interface a module augments so `defineConfig` accepts its key; `WhippetConfig` is now
  `WhippetOptions & ProjectOptions & ModuleConfig`.
- Two entries with one `meta.name` run once: the later one, at its place.
- A throwing `setup` stops startup with `whippet: modules: <name>: setup failed: <reason>. Fix the module's options,
or remove it.`, with the original error as `cause`.
- **Where modules run:** `loadConfig` (and `createApp`, for a config built in code) call `resolveProject`, which
  returns the final config without `modules` and `extends`. So `whippet dev`, `build`, `start`, `check` and the build
  steps that read the config (`readSettings`, `readStyleConfig`, prerendering) all see the same result. The work is
  cached per config object, so a module runs once per process. A config without `modules` and `extends` comes back
  unchanged: existing projects take no new code path.
- `whippet.dev` is `true` only when `NODE_ENV=development`, which `whippet dev` sets for its app process; `build`
  and `start` see `false`.
- `whippet()` alone does not apply modules. Given `modules` or `extends`, it throws
  `whippet: modules: the whippet() plugin does not apply modules itself. Create the app with createApp(...)`.
  Ignoring them silently would drop routes without a word.

## Not chosen

- **Package names as strings** (`modules: ["@acme/x"]`): untyped options, and a build would have to bundle a module
  it only learns about at runtime.
- Nuxt's behaviour was taken from memory: the nuxt.com module and layer guide pages answered 404 when this was
  written. Whippet's design does not depend on matching Nuxt.
