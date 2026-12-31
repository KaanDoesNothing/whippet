# 0551: Models are `t` schemas

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0550](0550-data-layer.md).

## Decision

- **Kinds.** Each column schema maps to one kind: `t.Integer()` integer, `t.Number()`/`t.Numeric()` number,
  `t.String()` string (`format: "uuid"`: uuid), `t.Boolean()`, `t.Date()`, a literal union or `t.UnionEnum` choice
  (text plus a `CHECK`), `t.Object`/`t.Array` JSON. Anything else (`t.BigInt()`, mixed unions) throws in
  `defineModel` with the list of what works.
- **Types per dialect.** SQLite: `INTEGER`, `REAL`, `TEXT`, booleans as `0/1`, dates as ISO text (sorts correctly),
  JSON as text. Postgres: `INTEGER`, `DOUBLE PRECISION`, `TEXT`/`UUID`, `BOOLEAN`, `TIMESTAMPTZ`, `JSONB`. Values are
  converted both ways from the model, so a row has the same JavaScript types on both.
- **`t.Nullable` means `NULL` is allowed; `t.Optional` means an insert may leave it out.** Only an optional column's
  `default` becomes a SQL default: `t.UnionEnum` sets `default` to its first value by itself, and a required column
  must be given on every insert anyway.
- **Rows** are `Required<Static<t.Object(columns)>>` plus `createdAt`/`updatedAt` (`timestamps`) and `deletedAt`
  (`softDeletes`); inserts make the key and nullable columns optional. The primary key is a type parameter so
  `find(id)` takes the key's type.
- **Names are used as written**, double-quoted, checked to be letters, digits and underscores. No camel/snake
  mapping: it would be the kind of hidden translation the layer avoids, and the admin example already uses camelCase
  columns. Recorded as a limit.
- **Relations** reference the other model by table name, so models need not import each other (no cycles):
  `hasMany(table, foreignKey)`, `hasOne(table, foreignKey)`, `belongsTo(table, column, { onDelete })`. `defineData`
  checks every target and column. `belongsTo` also produces a foreign key and, unless an index already leads with
  the column, an index (relations are loaded by that column).
