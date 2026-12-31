# 0726: The Prometheus endpoint

**Status:** accepted, 2026-12-31. Part of [0720](0720-telemetry-without-an-sdk.md). Follows the security headers
of [0202](0202-security-headers.md).

`GET <path>/metrics` (default `/_whippet/metrics`), on with `telemetry.metrics.endpoint: true`, answers the text
exposition format 0.0.4 (`text/plain; version=0.0.4; charset=utf-8`, `Cache-Control: no-store`). `HEAD` answers the
headers only. It is answered in an `onRequest` hook after the security headers and health checks, before sessions
and routing, so a scrape sets no cookie and is not traced or counted itself.

## Names

As the OpenTelemetry-to-Prometheus compatibility rules say: characters outside `[a-zA-Z0-9_:]` become `_` (runs
collapsed), a leading digit gets `_`, the unit becomes a suffix (`s` → `_seconds`, `By` → `_bytes`, `ms`, `%`;
annotations like `{request}` are dropped), counters end in `_total`, up-down counters are gauges. Label names get
the same treatment; values escape `\`, `"` and newlines. Histograms are written as cumulative `_bucket{le="…"}`
lines ending in `+Inf`, then `_sum` and `_count`. `# HELP` and `# TYPE` appear once per family.

## Who may read it

Off by default, because metrics reveal routes, traffic and errors.

- With `metrics.token` (at least 16 characters): only `Authorization: Bearer <token>`, compared with
  `timingSafeEqual`; `401` with `WWW-Authenticate: Bearer` otherwise.
- Without a token: only a loopback peer (`127.0.0.0/8`, `::1`, `::ffff:127.x`), and never a request carrying
  `Forwarded`, `X-Forwarded-For` or `X-Real-IP`: a reverse proxy on the same machine (the docs' Caddy setup) also
  connects from `127.0.0.1`, and these headers are how it gives itself away. `403` otherwise. The guide tells
  operators to set a token behind a proxy.

Not chosen: a separate port for metrics. It would need its own listener per worker and its own place in the
supervisor's port sharing, for a protection the token already gives.
