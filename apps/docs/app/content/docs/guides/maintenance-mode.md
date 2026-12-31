---
title: Maintenance mode
description: "whippet down and whippet up: a 503 with Retry-After for every route while you deploy, a secret path that lets you through, app/pages/503.whip, and health checks that keep working."
imports:
  Snippet: ../../../components/Snippet.whip
---

`whippet down` takes the app down for maintenance: every page, server route and live action answers `503 Service Unavailable` until `whippet up`, on every server process at once. A secret path lets you in to check the work before visitors do:

::Snippet(file="framework/maintenance.sh")

Put your own page in `app/pages/503.whip`; it renders with the root layout:

::Snippet(file="framework/app/pages/503.whip")

## How it works

`whippet down` stores a small record in the app's [storage](/guides/storage) under `maintenance:state`: when, `Retry-After`, the message and a SHA-256 hash of the secret. Every server process reads it at most once a second, so all of them go down and come back within a second of the command. When nothing is mounted at `maintenance` (memory, which processes do not share), the record is the file `.whippet/maintenance.json`, which works for every process on one machine.

While the app is down:

- Pages answer with `app/pages/503.whip`, or a built-in page with the message; `/api/...` and requests that ask for JSON get `{ "status": 503, "error": ... }`.
- `Retry-After` is set when `--retry` was given; responses are never cached.
- The [health endpoint](/guides/deploying#health-checks), files in `public/`, prerendered pages and the framework's scripts keep working, so load balancers keep the servers and pages that need no server stay up.
- Opening `/<secret>` sets an HttpOnly cookie for 12 hours and redirects home; with it, the app works normally.

`503.whip` is not a route: `/503` stays a 404.

## Options

| Option | Meaning |
| --- | --- |
| `--secret <s>` | The bypass path, 8 to 128 letters, digits, `-` and `_`. |
| `--retry <n>` | Seconds (or a duration such as `"5m"`) for `Retry-After`. |
| `--message <text>` | A line on the built-in 503 page. |
| `--root <dir>` | The project folder. |

Running `whippet down` again replaces the record; `whippet up` removes it.

## Security

Only the hash of the secret is stored, and the cookie holds the hash too, compared in constant time; it is `Secure` in production. Pick a secret you do not reuse, and change it per deploy.

## Limits

- Servers on several machines need a shared storage driver at `maintenance` (Redis, SQLite on a shared disk), as for [feature flags](/guides/feature-flags).
- Requests already in flight finish; the gate applies to requests that arrive after the next read.

