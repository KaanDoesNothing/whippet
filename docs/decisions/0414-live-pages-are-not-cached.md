# 0414: Pages with live components are never cached

**Status:** accepted, 2026-12-30. Security-relevant.

A page with a live component embeds a snapshot signed for the identity of the visitor it was rendered for, valid for
`live.expiry` (2 hours by default) (0181). Serving it from the cache would hand that snapshot to another identity,
which either fails (actions refused) or, with a custom `identity` that ignores cookies, lets one visitor act on
another's state. It would also serve snapshots past their expiry.

Options considered: cache only for the guest identity; re-sign snapshots on every hit; never cache. Guest-only caching
depends on the app's `identity` function, which may read anything; re-signing means re-rendering, which is what the
cache saves. **So a response containing a snapshot (`data-whippet="`) is never stored**, whatever the rule says; it
gets `X-Whippet-Cache: BYPASS` and `Cache-Control: private, no-store`. Pages with only client components (no
snapshot) cache normally. To cache the rest of such a page, move the live part to a page that is not cached.
