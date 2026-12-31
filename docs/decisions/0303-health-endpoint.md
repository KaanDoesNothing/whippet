# 0303: The health endpoint

**Status:** accepted, 2026-12-30. Item 7 of [after milestone 9](../plans/after-milestone-9.md).

## Decision

A plugin option `health?: boolean`, off by default. With `health: true`, `GET` and `HEAD` on `<path>/health`
(`/_whippet/health` with the default `path`) answer `200`, `application/json`, `Cache-Control: no-store`:

```json
{ "status": "ok", "buildId": "3f9a…", "uptime": 12.5 }
```

`buildId` is the build id of live snapshots (0181): the same for every process started from one build, so a deploy
can be checked by asking each instance. The handler is an `onRequest` hook after the security headers and before
the cross-site check, static files, sessions and routing: it opens no session, sets no cookie and runs no
middleware, so probing it is cheap and cannot fail because of the app.

It lives in the plugin, not only in `whippet start`, so a drop-in Elysia app gets the same endpoint. It is off by
default because it reveals the build id and uptime, which a site may not want public; the Docker template's
`HEALTHCHECK` (0305) needs it on, and `whippet init docker` says so.

## Not chosen

- A path of its own (`/health`, `/healthz`): it could clash with a page or server route; `<path>` is already
  reserved for Whippet.
- Checks of the app's dependencies (database, ...): the app knows them, and can add its own route.
- Answering `503` while shutting down: the server stops accepting connections on SIGTERM (0304), which load
  balancers notice the same way.

**Update (0708):** `<path>/health/live` and `<path>/health/ready` were added beside this endpoint; see [0708](0708-overload-protection.md).
