# 0565: Gates and policies

**Status:** accepted, 2026-12-30.

- `defineGate(name, (user, ...args) => boolean)` and `definePolicy(name, { matches, before, ...actions })` register by
  name per process and return a frozen descriptor; passing the gate descriptor to `can` types its arguments.
- `can(ctx?, ability, ...args)` and `authorize(...)`, which throws `Forbidden` (403 on pages, JSON under `/api`). An
  ability is a gate name, `"policy.action"`, or an action whose policy is found by `matches(subject)`. Guests and
  unknown abilities are refused: deny by default.
- **Synchronous**, so templates can use them (0563). Rules that need data receive it as arguments.
- **Tokens:** with an API token, the ability must also be among the token's scopes (or `"*"`); sessions may do all
  their user may.
- Usable now in guards (`beforeHandle`), actions, server routes and templates; blueprints (0017 item 3) will call
  `authorize` with the policy named after the model.
