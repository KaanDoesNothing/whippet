# 0815: Blueprints answer only listed columns; `fields` is required (breaking)

**Status:** accepted, 2026-12-31. Settles the review item of [0798](0798-blueprint-answered-fields.md) (finding 3 of
[0795](0795-request-surface-audit.md)). Changes [0602](0602-blueprint-queries.md). **Breaking change.**

## Problem

Without `fields`, a blueprint answered every column of its model. A password hash, a token or an internal note added
to a model later was sent to everyone the policy lets read, with no change to the blueprint. 0798 kept the default
and documented it, and recommended requiring `fields` at the next breaking-change window. Nothing is published yet,
so that window is now; the user left the call to the safer default.

## Decision

- `fields` is required whenever the blueprint has an action that answers rows: `list`, `show`, `create` (answers
  the created row) or `update` (answers the changed row). 0798 named `list` and `show`; `create` and `update`
  answer through the same column list, so leaving them out would keep the leak for write-only blueprints.
- A blueprint with only `delete` needs no `fields` (it answers `204`).
- Without it, `defineBlueprints` throws at startup, like a missing `writable`:
  `whippet: blueprints.models.posts.fields: list, show answer rows, so list the columns a client may read: fields:
["title", "body", "status"]. The primary key is always answered.` The suggestion names the model's first columns.
- `fields: []` is allowed and answers only the primary key, which is always answered.
- The check is at startup, as `writable`'s is. A type-level requirement would need a conditional type over the
  `actions` tuple; the startup message is clearer, and `whippet check` does not type-check `whippet.config.ts`.

## Migration

Add `fields: [...]` with the columns clients may read to every blueprint with `list`, `show`, `create` or
`update`. The blog API example lists every column it answered before.

Tests: `packages/whippet/test/blueprints/blueprints.test.ts`, "defineBlueprints checks at startup".
