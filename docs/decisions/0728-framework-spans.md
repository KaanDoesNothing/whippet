# 0728: The framework's spans

**Status:** accepted, 2026-12-31. Part of [0720](0720-telemetry-without-an-sdk.md).

Every hook is in `src/telemetry/instrument.ts` and starts with one check of whether tracing (or metrics) is on;
when off, the traced function is called directly.

| Where                                                              | Span                                 | Attributes                                                                                                                            |
| ------------------------------------------------------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| global and folder middleware (`runMiddleware`)                     | `middleware`                         | `code.file.path`                                                                                                                      |
| each `@route` section (`renderEntry`)                              | `load`                               | `code.file.path`                                                                                                                      |
| a page's render                                                    | `render`                             | `code.file.path`                                                                                                                      |
| a server route's handler (`handleApi`)                             | `handler`                            | `http.route`, `code.file.path`                                                                                                        |
| a blueprint endpoint                                               | `blueprint`                          | `http.route`, `whippet.blueprint.method`                                                                                              |
| a live action / a refresh (push or poll)                           | `live action` / `live refresh`       | `whippet.component`, `whippet.action`                                                                                                 |
| each SQL statement of the data layer (SQLite and Postgres drivers) | its summary, `SELECT users` (client) | `db.system.name`, `db.operation.name`, `db.collection.name`, `db.query.summary`                                                       |
| `cached()` and the page cache (`cachedValue`)                      | `cache <name>`                       | `whippet.cache.name`, `whippet.cache.result`                                                                                          |
| `enqueue`                                                          | `send <queue>` (producer)            | `messaging.system=whippet`, `messaging.operation.type=send`, `messaging.destination.name`, `messaging.message.id`, `whippet.job.name` |
| a job run (`processNext`)                                          | `process <queue>` (consumer)         | `messaging.operation.type=process`, `messaging.message.id`, `whippet.job.name`, `whippet.job.attempt`, `whippet.job.outcome`          |
| an email delivery (every transport, direct or from the queue)      | `email send` (client)                | `whippet.email.transport`, `whippet.email.recipients`                                                                                 |

- **File paths** are relative to the working directory, so traces do not carry the server's directory layout.
- **SQL:** never the statement text or parameters, even though parameterized text would be allowed by the
  conventions: raw SQL can hold literals. The summary is the first keyword plus the first table after `FROM`,
  `INTO`, `UPDATE` or `TABLE`, comments removed.
- **Jobs and trace context:** the producer span's `traceparent` is stored with the job in a new optional `trace`
  field of `NewJob` and `JobRecord`. The memory and Redis backends keep it in the record they already store; the
  SQLite backend gets a `trace TEXT` column, added with `ALTER TABLE` to tables made earlier. The run is a new trace
  (a job may run hours later, and a retry is another run) with a **link** to the producer span, as the messaging
  conventions recommend; it is sampled when the linked span was. A run that throws records the exception on its span.
- **Emails** never record addresses or subjects.
- **Server routes** and other routed requests already have the request's server span; the `handler` span separates
  the handler's own time from middleware and validation.
