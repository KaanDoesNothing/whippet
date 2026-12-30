# 0181: Snapshot encoding, expiry and build id

**Status:** accepted, 2026-12-30. Implements the snapshot of [0170](0170-live-protocol-contract.md).

## Encoding

`base64url(JSON{c,i,b,p,s,u,t,x}) + "." + base64url(HMAC-SHA-256)` with the `snapshot` keys of
[0100](0100-key-derivation.md). The HMAC covers the base64url payload exactly as sent, so nothing is decoded or
parsed before `verify` (WebCrypto, constant time, every key of the ring) accepts it. A decoded payload whose
fields have the wrong types is refused like a bad signature. `t` and `x` are whole seconds since the epoch.
The instance id is 16 random bytes (base64url).

## The `live` option

```ts
whippet({ secret, live: { expiry: "2h", maxBody: 1024 * 1024, buildId, rateLimit } });
```

- `expiry`: seconds or a duration string (`parseDuration`), default `"2h"`.
- `maxBody`: bytes, at least 1024, default 1 MiB. State travels with every action, so the limit is generous.
- `buildId`: see below.
- `rateLimit`: see [0182](0182-action-endpoint.md).

## Expired snapshots reload

0170 lists 409 for another build only. An **expired** snapshot also answers `409 {"reload": true}`: the page
cannot continue with it, and reloading is the only recovery, exactly as for a new build. The same holds for a
signed snapshot naming a component this server does not have (0180).

## Build id

`live.buildId`, else `WHIPPET_BUILD_ID`, else a random id per process. It is read on first use, not when the
plugin is created, because a built server sets the variable in its entry module, which may run after modules
that already created the plugin.

- **Development** gets the per-process id: every restart of `whippet dev` invalidates open snapshots, which then
  reload (the dev server reloads them anyway).
- **`whippet build`** writes `process.env.WHIPPET_BUILD_ID ||= "<uuid made at build time>"` into the generated
  server entry (`serverEntrySource`), so all processes started from one build agree, and an environment value
  still wins.
- **Drop-in apps without `whippet build`** that run several processes must set `live.buildId` (for example the
  git commit), or a request reaching another process gets a 409 and a reload. The option's TSDoc says so.
