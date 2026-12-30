# 0211: `defineRoute` and validation of server routes

**Status:** accepted, 2026-12-30. Part of [0210](0210-server-routes.md).

## Decision

```ts
import { t } from "elysia";
import { defineRoute } from "whippet-lang/app";

export const POST = defineRoute({
  params: t.Object({ id: t.Integer() }),
  query: t.Object({ notify: t.Optional(t.Boolean()) }),
  body: t.Object({ name: t.String({ minLength: 1 }) }),
  handler: ({ params, query, body, ctx }) => ({ id: params.id, name: body.name }),
});
```

- The schemas type the handler's context through `Static<>`; a part without a schema keeps the raw type
  (`Readonly<Record<string, string | undefined>>` for `params` and `query`, `unknown` for `body`).
- Schemas are plain `t` values imported from `elysia`. The router validates them itself, with Elysia's
  `getSchemaValidator`, because it imports route modules on their first request (0111) and so cannot pass them to
  Elysia when it registers the route.

## Validation and status codes

| Part     | Validator                                          | Invalid                         |
| -------- | -------------------------------------------------- | ------------------------------- |
| `params` | coercing, extra properties allowed, as in `@route` | `404 { status, error }`         |
| `query`  | coercing, extra properties allowed, as in `@route` | `400 { status, error }`         |
| `body`   | no coercion; unknown properties **removed**        | `422 { status, error, issues }` |

- `params` and `query` behave exactly like `@route` (0110), so the same URL is valid or invalid for a page and a
  route alike, and invalid parameters name no resource (404).
- The body is not coerced: a JSON number is a number. Unknown properties are stripped (`normalize`) rather than
  refused, so a client can never set a field the handler did not ask for, yet an older client that sends an extra
  field keeps working. `422` matches Elysia's own validation status.
- `issues` is a list of `{ path, message }` (at most 10). Elysia's summary also quotes the value, which can be a
  password, so it is not sent. Elysia's coercing validators report no details, so `400` and `404` have no `issues`.
- Defaults from the schemas apply before validation (`applySchemaDefaults`), on a copy of the input.
- A body Elysia cannot parse (malformed JSON) is `400 { "error": "The body could not be parsed." }`.

## Not chosen

- **Registering each route with Elysia's own `{ params, query, body }` hooks:** that needs the module at startup,
  either by importing every route synchronously (which `whippet()` cannot do, 0111) or by making the plugin async,
  which Elysia's `app.handle()` does not wait for.
- **A `json()` helper:** `Response.json(value, { status })` is the platform's own and already does it.
