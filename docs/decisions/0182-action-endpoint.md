# 0182: The action endpoint

**Status:** accepted, 2026-12-30. Implements the endpoint of [0170](0170-live-protocol-contract.md) and replaces
[0032](0032-actions-endpoint-deferred.md).

Bindings: amended by [0320](0320-bindings-only-bound-paths.md) (only the paths the template binds) and [0321](0321-server-values-of-select-and-textarea.md) (nullable objects).

## Route

The plugin registers `POST {path}` with Elysia's `parse: "none"`, so the endpoint reads the body itself and can
stop at `live.maxBody`: `Content-Length` is checked first, then the bytes as they arrive (chunked requests have
no length, and a client can lie). Other methods at `path` keep Elysia's 404.

## Order of checks

Exactly the brief's order, with two additions marked *:

| #   | Check                                                   | Failure                                           |
| --- | ------------------------------------------------------- | ------------------------------------------------- |
| 1   | Origin, with `crossSiteCheck` (0102)                    | 403                                               |
| 2   | Body size, then UTF-8                                   | 413, 400                                          |
| 3*  | `content-type: application/json`, body is a JSON object | 400                                               |
| 4   | Signature                                               | 400                                               |
| 5   | Expiry                                                  | 409 reload (0181)                                 |
| 6   | Build id                                                | 409 reload                                        |
| 7   | Identity: `identity(ctx)` equals the snapshot's `u`     | 403                                               |
| –   | Component registered                                    | 409 reload (0180)                                 |
| 8   | Binding paths and schemas                               | 400 path, 422 value                               |
| 9   | Action name                                             | 400                                               |
| 10  | Argument schemas                                        | 422                                               |
| 11* | `live.rateLimit` hook                                   | 429                                               |
| 12  | Guard                                                   | 403 (`Forbidden`), 404 (`notFound`), `{redirect}` |

Then the action, the loads, the render, the state check (0180) and a new snapshot with the same instance id.

- **Origin.** The endpoint runs the check itself even when the app passes `crossSite: false`, and ignores
  `crossSite.skip` (skipping is for webhooks); `allowOrigins` still applies. The global check normally answers
  first with its plain-text 403.
- **Content type.** Not in the brief's list, but a cross-site form cannot send `application/json` without a
  CORS preflight, so it is a second, free defence.
- **Bindings.** `bindings` must be an object. Each key is a dotted path; every segment must be an identifier
  and not `__proto__`, `constructor` or `prototype`. The first segment must be state with a `t` schema (own
  key of `live.state`, not `null`), each further one a property its object schema declares (`propertySchema`:
  TypeBox `Kind` `Object`, own key of `properties`). Bindings apply to a deep copy of the snapshot's state, and
  each touched root is then checked against its schema (no coercion, no extra properties).
- **Action names.** A string matching an identifier, not a name of `Object.prototype` (`constructor`,
  `__proto__`, `toString`, `hasOwnProperty`, `valueOf`, …) or `prototype`, an own key of `live.actions`, whose
  value has `run` and `params`. The compiler should refuse declaring an action with one of those names.
- **Arguments.** `args` defaults to `[]`; it must be an array with exactly one value per parameter, each
  matching its schema without coercion.
- **Rate limit.** `rateLimit({ request, ctx, component, action })` runs after every cheap check, so it sees a
  verified component and action, and before the guard, so a limited request does no work. Requests refused
  earlier never reach it; they cost one HMAC at most.
- **Identity.** Refused with 403 rather than a reload, as 0170 says. A signed-out visitor therefore gets a 403
  on their next action rather than the guard's redirect to the login page; the browser runtime may choose to
  reload on 403.

## Responses

`200 {html, snapshot, events, errors}`; `200 {redirect}` when the guard, action, load or render throws (or the
action returns) a `Redirect`; `409 {reload: true}`; otherwise `{error}`. `errors` holds the first value per key
of every `fail()` call of the action, and of a `Failure` the action returns. Responses carry
`cache-control: no-store`.

**Production:** every refusal and error answers with a generic message per status and an `id`, and `log(detail,
id)` receives the detail (the plugin's `log`, default `console.error`). Logging refusals too means a tampered
request leaves a trace. Development answers with the detail and logs nothing.

## Concurrency and replay

Nothing is shared between requests except the registry: each starts from its own snapshot, applies bindings to
its own copy, and signs its own result. Two requests carrying one snapshot both succeed, independently. That is
the documented replay: a snapshot is valid until it expires, and actions must check current data themselves.
