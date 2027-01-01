# 0850: Every error of an action request answers in the endpoint's JSON

**Status:** accepted, 2027-01-01. Closes the first half of item 2 of [0024](0024-loop-wave-six.md) and the
"error that escapes the action endpoint" gap of [0840](0840-thrown-error-codes.md). Keeps the endpoint's answers
of [0170](0170-live-protocol-contract.md) and [0182](0182-action-endpoint.md). No new syntax, no new dependency.

## The problem

The action endpoint caught the errors of the guard, the action, the loads and the render, but not those raised
before them. Each of these reached the plugin's `onError` and got the HTML error page (production), Elysia's
default text (development), or a plain-text refusal:

| Raised by                                                       | Answer before                                |
| --------------------------------------------------------------- | -------------------------------------------- |
| a throwing `live.rateLimit` or `identity` hook                  | HTML error page / Elysia's text              |
| the snapshot keys (a rejected keyring)                          | HTML error page / Elysia's text              |
| a request body whose stream fails while it is read              | HTML error page / Elysia's text              |
| the app's `context`, the session or accounts (the `resolve`)    | HTML error page; `redirect()` a 303          |
| a global hook of the app's own Elysia app (`onBeforeHandle`)    | HTML error page                              |
| the plugin's own cross-site check (`crossSite` on, the default) | plain-text 403 "Cross-site request refused." |

The browser runtime reads anything that is not the contract's JSON as a failed action with no message, so the
visitor saw the generic notice, and a thrown `redirect()` was a 303 that `fetch` with `redirect: "error"` turns into
a network failure: the "offline" notice, not the login page.

## Decision

- `handleAction` runs its checks and the action inside one `try`, and every error goes through `actionFailure`
  (`src/live/endpoint.ts`): `redirect()` is `{ redirect }`, `Forbidden` a 403, `notFound()` a 404, a client that left
  the silent 499 (0825), anything else a 500 with the message in development, or the generic message and the id of
  the log record in production.
- The plugin's `onError` answers a `POST` to the action path with `actionFailure` too, for errors raised before the
  endpoint runs, when the error is a redirect, `Forbidden`, `notFound()` or a server fault by
  [0840](0840-thrown-error-codes.md)'s codes. A thrown `status(...)` (`ElysiaCustomStatusResponse`) and Elysia's own
  non-fault codes keep Elysia's answer: the app chose them. Elysia sets `set.status` from a thrown value's own
  `status` (a `Redirect`'s 303) and would apply it to the returned response, so the hook sets it to the answer's.
- The plugin's global cross-site check skips a `POST` to the action path: the endpoint runs the same check itself
  (with `allowOrigins`, without `skip`, 0182), and refuses in its JSON, logged with an id in production.

The browser runtime needed no change: `readOutcome` already reads `{ error }` at any status, shows the message, and
reloads on 403 (`test/client/units.test.ts` covers those answers).

### Rejected

- **Answering JSON for every request that accepts JSON.** The runtime sends `accept: application/json`, but so do
  the app's own `fetch` calls to its pages; the action path is the endpoint's contract, the header is not.
- **Letting the global cross-site check answer JSON on the action path.** Two places would decide the endpoint's
  refusal; the endpoint already checks every action request.

## Tests

`packages/whippet/test/live/endpoint.test.ts`, "errors around the endpoint answer in its JSON", through `app.handle`
unless noted. All seven fail without the change.

- a throwing `live.rateLimit`: JSON 500 with the message in development, generic with the logged id in production;
- a throwing `identity` hook: JSON 500, generic, logged, no action run;
- a rejected snapshot keyring (`handleAction` called directly with a `liveConfig`): JSON 500, logged;
- a request body stream that errors while read: JSON 500, logged;
- the app's `context` throwing an `Error` (JSON 500), a `redirect()` (`{ redirect: "/login" }` with 200) and
  `Forbidden` (JSON 403 with the generic message, logged);
- a global `onBeforeHandle` of the app's own throwing an `Error` (JSON 500); one throwing `status(418, "Teapot.")`
  keeps its 418 and body;
- a cross-site action request with the global check on: JSON 403 "Forbidden." with the logged id; a cross-site `POST`
  to a page keeps the plain-text refusal.

## Gaps

- The overload gate's 503 (`http.maxConcurrent`) on the action path is still plain text; the runtime shows its
  generic notice for it, which is the right message. Maintenance mode already answers JSON to the runtime.
- The upload (`<path>/upload`) and push (`<path>/events`) endpoints are not changed here.
