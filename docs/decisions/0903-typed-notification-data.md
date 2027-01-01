# 0903: Typed notification data

**Status:** accepted by the lead, 2027-01-01. Closes finding 8 of [0870](0870-dogfooding-findings.md) (low). Builds
on [0577](0577-notifications.md) and [0900](0900-postgres-notifications.md). No new dependency.

## Problem

`listNotifications()` answered `data: unknown`, so the tracker's inbox cast every entry
(`item.data as { kind?: string; ... }`), and a change to `toDatabase` was never seen by the template.

## Decision

- **`listNotifications(user, { type: notification })`**, as 0870 proposed: lists only that notification's entries
  (the stores filter on the `type` column) and types `data` as what its `toDatabase` answers:
  `StoredNotification<Stored>`.
- **The stored type is a third type parameter**, `defineNotification<Data, User, Stored>`, defaulting to `unknown`.
  TypeScript cannot infer one type argument while two are given, so an app that writes
  `defineNotification<Activity, Recipient>` keeps `unknown` until it adds the third; one that gives none and
  annotates the callbacks gets all three inferred. `Notification` carries it in a type-only symbol property, never
  set at run time, so a typed notification is still accepted wherever a `Notification<Data, User>` is.
- **Nothing breaks.** Without `type` the answer is `StoredNotification<unknown>`, the old type, and every existing
  call and definition type-checks unchanged. `InboxQuery` is unchanged; the filter is `InboxFilter`, which adds
  `type`.
- **A claim, not a check.** The type describes what `toDatabase` answers now; entries stored before a change keep
  their old shape. Each entry was checked as JSON when it was stored; the guide says so.
- The tracker's notification gives its stored type (`InboxEntry`), and its inbox lists `{ type: issueActivity }`
  with no cast.
