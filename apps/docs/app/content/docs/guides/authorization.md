---
title: Authorization
description: "defineGate and definePolicy for who may do what, checked with can and authorize in guards, actions, server routes and templates; a policy's load reads roles from the database."
imports:
  Snippet: ../../../components/Snippet.whip
---

Authorization answers whether the signed-in user may do something. A gate is one named ability; a policy holds the actions on one kind of thing. `can` answers `true` or `false`, and `authorize` throws `Forbidden`, which the app answers with 403.

::Snippet(file="framework/app/policies.ts")

In a server route, check after loading what the rule needs:

::Snippet(file="framework/app/api/posts/[id].ts")

In a template, leave out `ctx`:

::Snippet(file="framework/app/components/PostActions.whip")

## Roles in a table

When the rules need data that is not on the user or the record, such as roles kept in a `members` table, give the policy a `load`. It may be async; its result is the third argument of every rule and of `before`:

::Snippet(file="framework/app/team-policies.ts")

The plugin runs every policy's `load` once per request of a signed-in user, after it knows the user and before the page, action, live action, server route or blueprint runs. Rules stay synchronous, so templates keep calling `can()`, and a change in the table counts from the next request on: nothing is copied onto the account.

## How it works

- `can(ctx, "publish-posts")` calls the gate of that name; `can(ctx, publishPosts)` passes the gate itself, with typed arguments.
- `can(ctx, "update", post)` finds the policy whose `matches` accepts `post` and calls its `update`. `can(ctx, "posts.update", post)` names the policy.
- A policy's `before` decides every action for some users (answer `true` or `false`), or answers `undefined` to go on.
- Guests are refused, and so is an ability no gate or policy knows. Rules receive the stored user, never a copy from the session. Only `true` allows.
- Checks are synchronous: the plugin loaded the user, and what the policies load, before the page or route ran. Load the record first, then check.
- `authorize` answers its subject, so a `@route` load checks and keeps the record in one line: `load project = authorize(ctx, "projects.view", (await findProject(params.key)) ?? notFound())`.
- `load` results are kept per request and per function: policies that share one `load` function share one call. `policyData(ctx, policy)` reads the result, for a blueprint's `scope` or a template that shows a role.
- After a change that the same request checks again, such as a new role, call `await loadPolicies(ctx)` to run the loads again; the next request loads anew anyway.
- With an [API token](/guides/api-tokens), the token also needs a scope named like the ability (`"publish-posts"`, `"posts.update"`) or `"*"`.

## Options

| Function | Arguments | Example |
| --- | --- | --- |
| `defineGate(name, rule)` | `rule(user, ...args) => boolean` | `defineGate("export", (user) => user.data.plan === "pro")` |
| `definePolicy(name, rules)` | `matches`, `before`, `load`, one rule per action | `definePolicy("posts", { update: ... })` |
| `can(ctx?, ability, ...args)` | a name, `"policy.action"`, or a gate | `can("update", post)` |
| `authorize(ctx?, ability, ...args)` | the same; throws `Forbidden`, answers the subject | `authorize(ctx, "delete", post)` |
| `policyData(ctx, policy)` | a policy with `load` | `policyData(ctx, projects)?.get(teamId)` |
| `loadPolicies(ctx)` | the request's context | `await loadPolicies(ctx)` |

A policy's rules:

| Rule | Receives | Answers |
| --- | --- | --- |
| `matches` | any value | whether the policy is for it |
| `load` | the user and the context | anything, or a promise of it |
| `before` | the user, the action and what `load` answered | `true`, `false` or `undefined` |
| an action | the user, the subject and what `load` answered | `true` to allow |

Type a policy with its subject and what it loads: `definePolicy<Project, Roles>(...)`. Without a `load`, the second type is `undefined` and leaving it out keeps policies written before `load` unchanged.

## Security

Define gates and policies in a module that loads at startup, such as one imported from `whippet.config.ts`; an ability nobody defined is refused, never allowed. A policy with a `load` defined after a request started throws when that request checks it, rather than guessing.

A rule that returns a promise (an `async` rule) throws a `TypeError` instead of allowing: a promise is truthy, so it would otherwise allow everything. Read what the rule needs in `load`.

## Limits

- Rules must be synchronous, so templates can call them; `load` is the async part.
- `load` runs on every request of a signed-in user, whether the page checks or not. Keep it to one query (join what the rules need), or cache it with [`cached`](/guides/caching-and-route-rules).
- A `load` that throws fails the request with 500: a database outage is not a refusal.
- Gates have no `load`; use a policy, or pass what the gate needs as an argument.
- Gates and policies are kept per process, by name; defining one twice replaces it.
