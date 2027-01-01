---
title: Blueprint APIs
description: "REST endpoints under /api/<model> generated from your models with defineBlueprints: validated by the model, limited to listed filters and fields, and refused unless a policy allows."
imports:
  Snippet: ../../../components/Snippet.whip
---

A blueprint turns a [model](/guides/models) into a JSON API without writing routes: list with filters, sorting and pages, show, create, update and delete under `/api/<model>`. Nothing is exposed until you list it: the actions, the filters, the sortable fields, the fields answered and the fields a client may write. Every request is checked by the model's [policy](/guides/authorization).

The blog API example opts its posts model in, in `whippet.config.ts`:

::Snippet(file="examples/blog-api/whippet.config.ts")

Its policy decides who may do what:

::Snippet(file="examples/blog-api/app/policies.ts")

That gives these endpoints:

```sh
curl "localhost:3000/api/posts?status=published&sort=-createdAt&page=2" -H "Authorization: Bearer whp_…"
curl localhost:3000/api/posts/7
curl -X POST localhost:3000/api/posts -H "content-type: application/json" -d '{"title":"Hello"}'
curl -X PATCH localhost:3000/api/posts/7 -H "content-type: application/json" -d '{"status":"draft"}'
curl -X DELETE localhost:3000/api/posts/7
```

## How it works

- **List** `GET /api/posts` answers `{ rows, total, page, pages }`, the same `Page<T>` as `paginate()`. `?column=value` filters by a listed filter, `?sort=-createdAt,title` sorts by listed columns (`-` for descending; the key comes last so pages are stable), `?page` and `?perPage` page, and `?fields=title,status` picks answered fields (the key always comes along).
- **Show** `GET /api/posts/:id` answers the row's allowed fields. `?fields=` works here too.
- **Create** `POST /api/posts` takes a JSON object with writable fields only, validated by the model's schema, adds what `assign(ctx)` returns (such as the author), and answers `201` with the row and a `Location` header.
- **Update** `PATCH /api/posts/:id` takes some writable fields. Defaults are not applied, so a field you leave out keeps its value.
- **Delete** `DELETE /api/posts/:id` answers `204`.
- Each request checks the policy action of the same name: `posts.list`, `posts.show`, `posts.create`, `posts.update`, `posts.delete`. Show and delete pass the row; a row the user may not `show` is answered `404`, as if it did not exist. A list leaves out rows the user may not `show`.
- Create passes the row it would insert: the body with what `assign` adds. Update passes the row, then the row as it would be after the change, and both must pass, so a client cannot move a row where it may not write, such as into another team's project.
- Sessions and [API tokens](/guides/api-tokens) both work. A token also needs the scope, such as `posts.list`, listed in `apiTokens.scopes`.
- A file in `app/api` at the same path, such as `app/api/posts/[id].ts`, replaces that path's generated endpoints. The DevTools Routes tab lists blueprint paths as `(blueprint posts)`.
- To keep the list on screen current, pair the API with a [live query](/guides/live-queries).

## Options

`defineBlueprints({ data, models })` from `whippet-lang/data` takes the app's `defineData` object and a blueprint per model key, and goes in the `blueprints` option. It is checked at startup: a name that is not a column, a writable key or timestamp, a page size out of range, or a missing `fields` or `writable` list stops the app with a `whippet: blueprints.models.<key>...` message.

| Option       | Type                                                 | Default                             | Example                                         |
| ------------ | ---------------------------------------------------- | ----------------------------------- | ----------------------------------------------- |
| `actions`    | list of `list`, `show`, `create`, `update`, `delete` | required                            | `["list", "show"]`                              |
| `policy`     | policy name                                          | the model key                       | `"articles"`                                    |
| `filters`    | columns, not JSON ones                               | none                                | `["status", "authorId"]`                        |
| `sort`       | columns                                              | none                                | `["createdAt"]`                                 |
| `fields`     | columns answered and selectable                      | required for list, show, create, update | `["title", "status"]`                       |
| `writable`   | declared columns, not the key                        | none (needed for create and update) | `["title", "body"]`                             |
| `perPage`    | 1 to 1000                                            | `20`                                | `50`                                            |
| `maxPerPage` | 1 to 1000                                            | `100`                               | `200`                                           |
| `scope`      | `(ctx) => where` or a `sql` fragment, or a promise of one | none                           | `(ctx) => ({ authorId: currentUser(ctx)?.id })` |
| `assign`     | `(ctx) => values`, or a promise of them              | none                                | `(ctx) => ({ authorId: currentUser(ctx)!.id })` |

Every error is JSON, `{ "status", "error" }`, and no answer is cached (`cache-control: private, no-store`):

| Status | When                                                                                                                                    |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `400`  | An unknown query name, a repeated one, a value of the wrong kind, a sort or field not listed, `perPage` over `maxPerPage`, broken JSON. |
| `401`  | No session and no valid token, with `WWW-Authenticate: Bearer`.                                                                         |
| `403`  | The policy refused, or there is no policy of that name.                                                                                 |
| `404`  | No such row, or one the user may not see.                                                                                               |
| `405`  | A method whose action is not listed, with `Allow`.                                                                                      |
| `409`  | A create or update that breaks a unique index, such as a taken slug. The answer does not name the index.                                |
| `413`  | A body over `http.maxBody`.                                                                                                             |
| `415`  | A body that is not `application/json`.                                                                                                  |
| `422`  | A field that is not writable, or a value the model's schema refuses, with `issues: [{ path, message }]`.                                |

## Security

- **Deny by default.** Without a policy of the blueprint's name every request is refused; a missing rule refuses its action; guests get `401`.
- **Mass assignment.** Only `writable` fields are accepted. Any other field, including the key, timestamps and server-set columns, is a `422` rather than dropped silently. `assign` values win over the body.
- **No arbitrary columns.** Filters, sorts and fields outside the lists are a `400`, so a client cannot probe hidden columns. Values become query parameters; nothing is spliced into SQL.
- **Answered columns.** A blueprint answers only the columns in `fields`, plus the key. `fields` is required whenever `list`, `show`, `create` or `update` is enabled, so a password hash, token or internal note added to a model later is never answered by accident; a column left out of `fields` cannot be selected with `?fields=` either. Without it, startup stops with `whippet: blueprints.models.posts.fields: list, show answer rows, so list the columns a client may read: fields: ["title", "body", "status"]. ...`.
- **Rows per user.** Show, update and delete check the policy with the row, and `scope` narrows every query in SQL. A filter is added to the scope, never in place of it.
- **Cross-site requests** are refused before the handler, as for every route, and writes need `application/json`, which a plain HTML form cannot send.

## Limits

- Filters are equality only; ranges, `like` and `null` need an `app/api` route.
- `total` counts the scoped rows before rows the policy hides are left out. Make `scope` match the `show` rule so pages stay full. When the rule reads what its policy loads (roles in a table, see [authorization](/guides/authorization)), `scope` can read the same with `policyData(ctx, policy)` instead of a second query.
- No relations in answers and no bulk writes. A foreign-key failure is still a `500`.
