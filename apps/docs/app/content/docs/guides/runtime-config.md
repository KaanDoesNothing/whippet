---
title: Runtime config
description: "runtimeConfig: defaults in whippet.config.ts, WHIPPET_* environment variables at startup, ctx.config on the server and publicConfig() in the browser."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

Runtime config is the settings that differ between machines: API keys, addresses, limits. Write the defaults in `whippet.config.ts`; environment variables replace them when the server starts, so one build runs anywhere. The server reads them as `ctx.config`; the browser sees only the `public` part.

::Snippet(file="framework/config-runtime.ts")

In production, set the variables:

::Snippet(file="framework/runtime-env.sh")

## How it works

Each value has a variable: `WHIPPET_` followed by its path in capitals, with `_` between words and between levels. `paymentsKey` is `WHIPPET_PAYMENTS_KEY`, `public.apiBase` is `WHIPPET_PUBLIC_API_BASE`, `db.poolSize` is `WHIPPET_DB_POOL_SIZE`. Only keys that are in the config are read, so other `WHIPPET_` variables change nothing.

A variable is read as the type of its default: a number default needs a number, a boolean `true`, `false`, `1` or `0`, an array or object JSON. A variable may replace a whole object with JSON. The result is frozen.

On the server, `ctx.config` is the whole config, in routes, `@route` loads and components:

::Snippet(file="framework/app/api/checkout.ts")

Outside a request, `runtimeConfig()` from `whippet-lang/config` returns the same object. In browser code, `publicConfig()` from `whippet-lang/client` returns the `public` part:

::Snippet(file="framework/public-config.ts")

Describe your keys once, and both are typed:

::Snippet(file="framework/runtime-config-types.ts")

## Options

`runtimeConfig` is an object of JSON values: strings, numbers, booleans, `null`, arrays and objects. `public` is an object of values the browser may see; it defaults to `{}`.

## Security

::Callout(title="public is public" tone="warning")
  Everything under `public` is written into every page that has `@whippetHead`, in a `<script type="application/json">` tag. Never put a secret there. Values outside `public` never leave the server.

- The tag escapes `<`, `>` and `&`, so a value cannot end the tag or add markup, whatever the environment sets.
- A key whose variable Whippet reads itself, such as `secret` (`WHIPPET_SECRET`, the signing secret), is refused, so a config value can never pick up the signing secret by accident.
- Startup stops with a message naming the key and the variable when a value does not fit its type: `whippet: runtimeConfig.retries: WHIPPET_RETRIES="many" is not a number. Set it to a number such as 3.`

## Limits

- Variables are read once, at startup. Changing one needs a restart.
- Values are JSON: no dates, functions or `Infinity`.
- An empty default (`paymentsKey: ""`) is a valid value. Check in your own code that a required key is set.
