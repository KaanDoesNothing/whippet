# 0895: Policies load what their rules need, once per request

**Status:** accepted by the lead, 2027-01-01 (the user left the design to Claude: "do what's best"). Answers finding 1
of [0870](0870-dogfooding-findings.md) (high) and the API half of finding 3. Builds on [0565](0565-authorization.md)
and [0604](0604-blueprint-authorization.md).

## Problem

Rules (`definePolicy`, `defineGate`) and a blueprint's `scope` were synchronous, and every query of
`whippet-lang/data` is a promise. A rule could not read a role kept in a table. The tracker copied each account's
memberships into `data.teams` after every change (two stores written one after the other) and copied `teamId` onto
every issue so a rule saw it in the row.

## Options

1. **Async rules** (`can` answers a promise). Templates cannot await, and an `@if can(...)` on a promise is always
   truthy: it would allow everything. Every call site would change. Refused.
2. **`canAsync` next to `can`.** Two vocabularies, and templates still could not use the async one. Refused.
3. **A per-request `load` on the policy, rules stay synchronous** (0870's proposal). Chosen.
4. **One app-wide `accounts.load(user)` that extends the user.** Simpler, but mixes authorization data into the user
   object every hook and store sees, and cannot be typed per policy. Refused.

## Decision

- `definePolicy<Subject, Loaded>(name, { load, before, matches, ...rules })`. `load(user, ctx)` may return a promise.
  Its result is the third argument of every action rule and of `before`. `Loaded` defaults to `undefined`, so
  existing policies and their types are unchanged.
- **When it runs.** The accounts plugin runs every registered `load` after it has identified the user (session,
  remembered device or API token) and before anything of the request runs: pages and their `@route` loads, layouts,
  actions, live actions and refreshes (both go through the action endpoint), server routes and blueprints. Signing in
  during a request runs them for the new user. Guests load nothing. So `can()` stays synchronous and templates are
  unchanged: they read permissions through `can()`, which sees the preloaded result.
- **Cached per request and per function.** Results are kept per context in a `WeakMap`, keyed by the `load`
  function, so policies that share one function (the tracker's four) make one call. `policyData(ctx, policy)` reads
  the result, typed, for a blueprint's `scope` or a template that shows a role. `await loadPolicies(ctx)` runs the
  loads again after a change the same request checks again.
- **No cost for sync policies.** Without a policy that has `load`, the plugin awaits nothing: `runLoaders` answers
  `undefined` before creating a promise. `bun bench/run.ts --check` shows no change.
- **Fail loudly, never open.**
  - A `load` that throws fails the request (500): a database outage is not a refusal, and not a grant.
  - A check of a policy whose `load` did not run for this user (a policy defined after the request began, or a
    context the plugin never prepared) throws an `Error` that names the policy and says to define policies at
    startup or call `loadPolicies(ctx)`, instead of guessing either way.
  - A rule or gate that returns a promise throws a `TypeError`: a promise is truthy. Only `true` allows, so a rule
    that answers `"yes"` refuses.
  - `load` is reserved next to `matches` and `before`: `can(ctx, "posts.load")` refuses.
- **Blueprints.** `scope` and `assign` may return a promise. Both run inside the request after the loads, so `scope`
  can read `policyData` instead of querying again.
- **`authorize` answers its subject** (finding 3, the API part): `load project = authorize(ctx, "projects.view",
(await find(key)) ?? notFound())`. Its return type was `void`, so nothing breaks. The `@route` guard line stays a
  syntax proposal for the user.
- **Gates** get no `load`: a gate is one rule with its arguments; what it needs is passed in, or it becomes a policy.

## Type-checking

`definePolicy<Project, Roles>` types `load` to answer `Roles` (or a promise of it) and the third parameter of each
rule. Rules keep annotating their parameters, as before (the rules object has an index signature, so parameters are
not inferred from it). `policyData` answers `Loaded | undefined`: `undefined` for guests.

A hole: a named property must fit the index signature, so the signature includes `load`'s shape, and an `async` rule
type-checks when `Loaded` is inferred rather than given. It throws at its first check (above). With the types given
(`definePolicy<Post, Roles>`), TypeScript refuses it; the guide shows them given.

## Cost

One `load` per signed-in request, whether the page checks or not. The guide says to keep it to one query (the
tracker joins memberships and projects) or to cache it. Running the loads lazily on the first check is impossible
while checks are synchronous; knowing which policies a page will check would need the compiler to trace them.

## Tracker

`app/policies.ts` loads the user's memberships and their teams' projects in one query (`loadAccess`), shared by all
four policies. Removed: `syncRoles` and `data.teams`, the `rolesOf` helper, `issues.teamId` (migration 0002 for SQLite
and Postgres, with a down migration that restores the column from the project) and the `allowed` wrapper. The
dashboard and the issues blueprint's `scope` read `policyData` for the user's projects.
