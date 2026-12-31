# 0482: A rate limit and a pending-file cap for the upload endpoint

**Status:** accepted, 2026-12-30. Closes item 6 of [0459](0459-gaps-after-forms-and-data.md).

## Decision

- **`uploads.rateLimit`**, with the shape of `live.rateLimit`: called with
  `{ request, ctx, component: "", action: "upload" }` after the origin check and before the body is read; `false`
  answers `429`. When it is not set, `live.rateLimit` is called the same way, so one hook limits actions and uploads.
  It is off unless one of them is given, as for actions: a useful rate depends on the app.
- **`uploads.maxPending`** (default `20`, `false` turns it off): a protection, so on by default. One owner (the
  visitor's live identity and client address) may hold that many uploads whose file is still under `tmp/`. The next
  one is refused with `429` before anything is stored. A form that saves the file (`save()` moves it out of `tmp/`)
  frees its place; an expired token frees it on the owner's next upload. The address is part of the owner because
  apps without sessions share one identity (`"guest"`).

The count lives in the process (`src/forms/pending.ts`), like `rateLimit` from `whippet-lang/auth`; several processes
each allow `maxPending`. The guide says so.

## Tests

`packages/whippet/test/forms/upload-limits.test.ts`.

**Update (0705):** with shared storage the pending count is kept there, across processes; see [0705](0705-shared-rate-limits.md).
