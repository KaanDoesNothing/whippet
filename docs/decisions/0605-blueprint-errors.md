# 0605: Blueprint errors

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0600](0600-blueprints.md).

Every answer is JSON in the server routes' shape `{ status, error, issues? }` (0213): `400` query, `401` no user,
`403` refused, `404` missing or hidden, `405` method, `413` body size, `415` not JSON, `422` with `issues`. A thrown
`Unauthorized`, `Forbidden` or `notFound()` from `scope` or `assign` maps to its status; anything else is logged and
answered `500` with an id and no details in production, through the same `apiError` as server routes. Database
constraint failures (a unique index) were `500` at first (0609); a unique failure is `409` since [0627](0627-blueprint-unique-conflicts.md).
