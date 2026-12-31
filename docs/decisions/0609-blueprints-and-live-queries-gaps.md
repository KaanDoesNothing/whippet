# 0609: Blueprints and live queries: gaps

**Status:** open, 2026-12-31. Gaps raised, not decided.

1. **Filter operators** (`?createdAt[gte]=`, `like`, `null`) and multi-value filters: each needs its own allow list.
2. **Relations in answers** (`?with=author`) with field limits on the related model, and its policy checked.
3. **Constraint failures** (unique, foreign key) answer `500`; mapping them to `409`/`422` needs driver error codes
   for SQLite and Postgres.
4. **`total` and hidden rows.** A list counts scoped rows before rows that fail `show` are left out. A policy could
   offer a `scope(user)` the blueprint applies in SQL, so the two cannot disagree.
5. **Create and list rules get no subject.** A rule on the input (a user may only create drafts) needs an `app/api`
   route today.
6. **Bulk writes, `PUT` replace, ETags and conditional requests** are not offered.
7. **OpenAPI.** The plans hold everything needed to describe the API; a generated `/api/openapi.json` would help
   clients.
8. **Narrower live topics.** A live query refreshes on any change to its table. Per-row topics (`model:posts:42`) for
   detail pages, or server-side matching of ids against a cached result, would cut renders on busy tables.
9. **The `@server` reference page and the real-time guide** should mention model targets of `listen`; the new
   "Live queries" guide covers them for now.
10. **Formatter and grammar** need no change (the line's syntax is unchanged), but VS Code completion could offer
    `db.` tables after `listen`.
