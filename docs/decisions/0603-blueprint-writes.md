# 0603: Writes take explicit writable fields, validated by the model

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0600](0600-blueprints.md).

- **`writable` is required for create and update** (startup error otherwise) and may only name declared columns
  other than the primary key: never `createdAt`, `updatedAt`, `deletedAt` or the id. There is no default of "every
  column", the classic mass-assignment hole.
- **Unknown fields are refused, not stripped.** A field outside `writable` is `422` with
  `issues: [{ path: "/authorId", message: "Not a writable field." }]`. Server routes strip unknown properties
  (0211); a blueprint has no handler code that could rely on the stripped shape, and refusing tells the client its
  write did not do what it meant.
- **The model's schema validates** the writable columns: `t.Object` for create (defaults applied), `t.Partial` for
  update (defaults not applied, so a missing field keeps its value; an empty patch is `422`). Issues carry the path
  and message only, never the value.
- **`assign(ctx)`** returns server-owned values for create, merged over the body: the author, a tenant. It is the
  only way to set a column the client may not write.
- **JSON only:** a write without `application/json` is `415`. A plain HTML form cannot send JSON cross-site, which
  backs the origin check.
- Create answers `201` with `Location: /api/<key>/<id>`; delete answers `204`.
