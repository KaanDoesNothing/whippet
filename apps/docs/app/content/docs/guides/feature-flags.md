---
title: Feature flags
description: "Feature flags in whippet.config.ts: stable percentage rollouts, allow and deny lists, overrides in storage, ctx.flags in templates and routes, a DevTools tab and whippet flags."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

A feature flag turns part of the app on for some visitors and off for others, without a deploy. Define flags in config, read them as `ctx.flags` in templates and server code, and change them at runtime from the DevTools, an API or the command line:

::Snippet(file="framework/app/flags.ts")

::Snippet(file="framework/config-flags.ts")

A page reads a flag in `@route` like any other value:

::Snippet(file="framework/app/pages/checkout.whip")

The example site hides its sign-up section behind a flag; the section and its server route appear once `signup` is turned on:

::Snippet(file="examples/site/app/pages/index.whip")

## How it works

Each flag is on or off for a request. The first rule that applies decides:

1. An override for this identity, set with `setFlag(name, value, { identity })` or `whippet flags set name on --for id`.
2. An override for everyone.
3. `deny`: off for these identities or roles.
4. `allow`: on for these identities or roles.
5. `rollout`: on for that share of identities.
6. `default` (`false` when absent).

The identity is the plugin's `identity` option: the signed-in user when you set it so, else the session. A role is `ctx.role`, `ctx.roles`, `ctx.user.role` or `ctx.user.roles`, whichever your `context` returns. A rule can also be a function of `ctx`.

The rollout puts each identity in a stable bucket from 0 to 99.99, made from a SHA-256 hash of the flag's name and the identity. The same visitor keeps the same answer on every server, raising the percentage only adds visitors, and two flags at 20% reach different visitors.

A flag is decided the first time a request reads it, then kept for that request.

### Overrides

Overrides live in the app's [storage](/guides/storage) under `flags:<name>`, so they survive restarts. Each server process reads them before its first request and again in the background when its copy is older than five seconds; the process that sets one sees it at once. Mount a shared driver (Redis, SQLite or a folder) at `flags` so every process and `whippet flags` see the same overrides.

In code:

::Snippet(file="framework/flags-route.ts")

From the command line, with the project's config and storage:

::Snippet(file="framework/flags-cli.sh")

Under `whippet dev`, the DevTools' **Flags** tab lists every flag with its rules and has buttons to turn it on or off for everyone, or to clear the override.

## Options

The `flags` option is an object of flags by name. Names are letters, digits and `_`, starting with a letter.

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `default` | boolean | `false` | The value when no other rule applies. |
| `rollout` | `{ percent }` | none | On for this share of identities, from 0 to 100. |
| `allow` | list of strings or functions | none | On for these identities or roles. |
| `deny` | list of strings or functions | none | Off for these identities or roles; wins over `allow`. |
| `public` | boolean | `false` | Lets the value reach the browser through `publicFlags(ctx)` and JSON. |
| `description` | string | none | Shown in the DevTools and `whippet flags list`. |

`defineFlags()` returns its argument; with `FlagsOf<typeof flags>` it types `ctx.flags`, so a misspelt flag is a type error in templates and routes.

## Security

::Callout(title="Flags stay on the server" tone="note")
  `ctx.flags` is not copied when the context is spread or serialized, and `JSON.stringify(ctx.flags)` shows only flags marked `public`. A flag hides what the page renders; it is not access control. Check permissions in the route as well.

- `whippet flags` refuses to write to memory storage, where the running server would never see the change.
- The DevTools buttons exist only under `whippet dev`.

## Limits

- Flags are on or off; there are no variants with several values yet.
- Every visitor without a session shares the identity `"guest"`, so they all fall in the same rollout bucket. Turn sessions on, or set `identity`, for a percentage of anonymous visitors.
- Overrides take up to five seconds to reach other processes.
- Two processes setting overrides of the same flag at the same moment can lose one of the changes.
