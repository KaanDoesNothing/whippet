# 0628: Startup errors use one format

**Status:** accepted, 2026-12-31. Part of [0620](0620-public-api-audit.md).

## Decision

Every error the config and the plugin throw at startup reads `whippet: <key>: <problem>. <fix>.`, where `<key>` is
the config path (`session.maxAge`, `routeRules["/blog/**"].cache.maxAge`, `live.maxBody`, `auth.loginPath`).

## Changes

Older messages named the option as a call, `whippet({ secret }): ...`, `whippet({ live: { maxBody } }): ...`, or had
no prefix. They now use the format: `secret`, `path`, `auth.loginPath`, `context`, `api`, `pages` (and the other
folders the router scans), `i18n`, `site.url`, `crossSite.allowOrigins`, `securityHeaders.contentSecurityPolicy`,
`live.maxBody`, `live.buildId`, `live.expiry`, `session.maxAge`, `session.cookieName`, `routeRules`, and every duration (`parseDuration`) and size (`parseSize`) error. `parseDuration` now adds the prefix itself, as
`parseSize` did; callers that added `whippet: ` themselves (`jobs.pollInterval`, `routeRules`, `logging`) no longer
do, which had printed it twice for sizes.

Runtime errors thrown to developers outside startup (`defineRoute`, `enqueue`, `storage.set`) use the same shape
with the call as the key, such as `whippet: storage.set({ maxAge }): ...`.
