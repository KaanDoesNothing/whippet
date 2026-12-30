# 0102: Cross-site request check

**Status:** accepted, 2026-12-30. Implements the `Origin` and `Sec-Fetch-Site` requirement of the brief and
[0006](0006-sessions-and-auth.md).

## Rule

For a request whose method is not `GET`, `HEAD` or `OPTIONS`:

1. It passes when the `skip` option returns true, or when its `Origin` is in `allowOrigins`.
2. If `Sec-Fetch-Site` is present (every current browser sends it), only `same-origin` and `none` pass.
   **`same-site` is refused too**, because a sibling subdomain may be run by someone else (shared hosting, user
   content). Apps that post from a sibling subdomain list it in `allowOrigins`. This is stricter than "refuse
   `cross-site`", and follows Go's `CrossOriginProtection`.
3. Otherwise a request without `Origin` passes (a browser page did not send it, so no third party attached the
   cookies), and one with `Origin` passes only when its host equals the request URL's host. `Origin: null` is
   refused.

A refusal is `403` with a plain-text body. No token is needed, so plain forms such as `/login` work unchanged.

## Scope

The check runs in Elysia's `onRequest`, which is always global: it covers **every route of the app** that uses the
plugin, including routes added before the plugin, routes in groups and in a parent app, and 404s. That is broader
than "routes that use the session", but simpler to reason about, and non-GET routes that must accept cross-site
requests (webhooks) are rare and can be skipped:

```ts
whippet({
  secret,
  crossSite: {
    allowOrigins: ["https://admin.example.com"],
    skip: (request) => new URL(request.url).pathname.startsWith("/webhooks/"),
  },
});
whippet({ secret, crossSite: false }); // turns the check off
```

`allowOrigins` entries must be bare `http(s)` origins; anything else throws at startup.

## Known limit

The host comparison uses the request URL, which Bun builds from the `Host` header. Behind a proxy that rewrites
`Host`, browsers without `Sec-Fetch-Site` are refused; the proxy should keep `Host`, or the public origin goes in
`allowOrigins`.
