# 0602: What a list request may ask for

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0600](0600-blueprints.md).

`GET /api/posts?status=published&sort=-createdAt,title&page=2&perPage=50&fields=title,status`

- **Only listed names.** Each query name is `page`, `perPage`, `sort`, `fields` or a listed filter. Anything else,
  including `status[gt]` and a repeated name, is `400` with the allowed names. Refusing rather than ignoring means a
  client that believes it filtered by `role=admin` learns that it did not, and an attacker cannot learn which hidden
  columns exist by comparing answers.
- **Filters are equality** on the column's kind: integer, number, boolean, uuid, choice (one of its values), date
  and string are read from text; JSON columns cannot be filters (refused at startup). A value of the wrong kind is
  `400`. Operators (`gt`, `like`, `null`) are left out for now: each is more surface to secure, and an `app/api`
  route can do them.
- **The scope is its own `where`.** A filter on the same column is added to it with `AND`, never in its place.
- **Sort** takes listed columns with an optional `-`; the primary key is appended so pages are stable.
- **Pages:** `page` from 1 (clamped to the last page by `paginate`), `perPage` from 1 to `maxPerPage` (default 100,
  at most 1000 at startup). A larger page is `400`, not clamped: a client asking for a million rows has a bug.
- **Fields:** `fields` limits what is answered (default every column, required since [0815](0815-blueprint-fields-required.md)); `?fields=` picks among them, and the key is
  always included. Path ids are read like filters on the key; a wrong kind is `404`.
