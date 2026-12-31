# 0547: `whippet-lang/flags` and the `flags` option

**Status:** accepted, 2026-12-30. Implements item 4 of [0016](0016-ui-kit-and-app-helpers.md).

```ts
flags: { newCheckout: { default: false, rollout: { percent: 20 }, allow: ["admin"] } }
```

- **On or off.** A flag is a boolean. Variants (several values, A/B arms) would need a type per flag and weights; they
  can come later without changing this shape, and the guide lists them as a limit.
- **Rules, in order:** an override for this identity, an override for everyone, `deny`, `allow`, `rollout`, `default`
  (`false`). Overrides first, so an operator can always switch a flag; `deny` before `allow`, so a block wins.
- **Identities and roles.** The identity is the plugin's `identity` option (the one live snapshots use, 0103), so no
  second option is needed. The brief writes `allow: ["admin"]`, which is a role rather than an identity, so strings
  match the identity or a role, and roles are read from the context where apps already put them: `ctx.role`,
  `ctx.roles`, `ctx.user.role`, `ctx.user.roles`. A rule may also be a function of `ctx` for anything else. A new
  top-level option for groups was considered and left out: one more key for what the context already holds.
- **Stable bucketing.** SHA-256 of `name + "\0" + identity`, the first 32 bits modulo 10 000, as 0.00 to 99.99. The
  same identity gets the same answer on every server and after restarts; raising the percentage only adds
  identities; the flag name in the hash keeps two 20% flags from reaching the same visitors. `Bun.hash` was not used
  because its output is not promised to stay the same across versions.
- **Names** are identifiers (`/^[A-Za-z][A-Za-z0-9_]{0,63}$/`), so `ctx.flags.newCheckout` works in templates.
  Definitions are checked at startup with `whippet: flags.<name>...` errors.
- **Typing.** `interface Flags {}` in `whippet-lang`, augmented like `Session` and `RuntimeConfig`.
  `defineFlags(...)` returns its argument and `FlagsOf<typeof flags>` turns it into the interface, so a misspelt flag
  is a type error in templates (`whippet check`) and routes.
