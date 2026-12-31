---
title: Authorization
description: "defineGate and definePolicy for who may do what, checked with can and authorize in guards, actions, server routes and templates."
imports:
  Snippet: ../../../components/Snippet.whip
---

Authorization answers whether the signed-in user may do something. A gate is one named ability; a policy holds the actions on one kind of thing. `can` answers `true` or `false`, and `authorize` throws `Forbidden`, which the app answers with 403.

::Snippet(file="framework/app/policies.ts")

In a server route, check after loading what the rule needs:

::Snippet(file="framework/app/api/posts/[id].ts")

In a template, leave out `ctx`:

::Snippet(file="framework/app/components/PostActions.whip")

## How it works

- `can(ctx, "publish-posts")` calls the gate of that name; `can(ctx, publishPosts)` passes the gate itself, with typed arguments.
- `can(ctx, "update", post)` finds the policy whose `matches` accepts `post` and calls its `update`. `can(ctx, "posts.update", post)` names the policy.
- A policy's `before` decides every action for some users (answer `true` or `false`), or answers `undefined` to go on.
- Guests are refused, and so is an ability no gate or policy knows. Rules receive the stored user, never a copy from the session.
- Checks are synchronous: the plugin loaded the user before the page or route ran. Load the record first, then check.
- With an [API token](/guides/api-tokens), the token also needs a scope named like the ability (`"publish-posts"`, `"posts.update"`) or `"*"`.

## Options

| Function | Arguments | Example |
| --- | --- | --- |
| `defineGate(name, rule)` | `rule(user, ...args) => boolean` | `defineGate("export", (user) => user.data.plan === "pro")` |
| `definePolicy(name, rules)` | `matches`, `before`, one rule per action | `definePolicy("posts", { update: ... })` |
| `can(ctx?, ability, ...args)` | a name, `"policy.action"`, or a gate | `can("update", post)` |
| `authorize(ctx?, ability, ...args)` | the same; throws `Forbidden` | `authorize(ctx, "delete", post)` |

## Security

Define gates and policies in a module that loads at startup, such as one imported from `whippet.config.ts`; an ability nobody defined is refused, never allowed.

## Limits

- Rules must be synchronous, so templates can call them.
- Gates and policies are kept per process, by name; defining one twice replaces it.
