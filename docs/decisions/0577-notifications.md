# 0577: `whippet-lang/notifications`: `defineNotification` and `notify`

**Status:** accepted, 2026-12-30. Ideas from Laravel notifications (channels, `via`, `toMail`, `toDatabase`).

- `defineNotification<Data, User>({ name, via, queued, toMail, toDatabase, toPush, retries, backoff, timeout })`.
  A user is anything with an `id`, and an `email` for the mail channel.
- `toMail` returns `mailMessage(Component, props, options)`: a typed way to give `sendEmail`'s arguments, since a
  tuple of a generic component and its props cannot be typed without `any`. `to` defaults to the user's email.
- `notify(users, notification, data)` runs, per user, database, then mail, then push, so the push can carry the
  stored notification's id. Push publishes on `notifications:<user id>` with `{ type, id }` (no content: pages load
  it through their own guard), or what `toPush` returns.
- `queued: true` stores one job `notification:<name>` per user; the user and data must be JSON then.
- The inbox: `listNotifications`, `countUnread`, `markAsRead` and `deleteNotifications`, each scoped to one user
  id, so ids from a request cannot reach another user's notifications.
