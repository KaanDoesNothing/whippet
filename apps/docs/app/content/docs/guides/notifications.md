---
title: Notifications
description: "defineNotification and notify() send one message over mail, a database inbox and real-time push, with an inbox API to list and mark them read."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

A notification tells one user about something, over the channels that suit it: an email, an entry in an inbox on the site, and a push to the pages they have open. Define it once with `defineNotification` from `whippet-lang/notifications`, usually in `app/notifications`:

::Snippet(file="framework/app/notifications/comment-posted.ts")

Send it to one user or a list:

::Snippet(file="framework/app/api/comments.ts")

Show the inbox with a live component. It listens to the user's topic, so it renders again the moment a notification arrives:

::Snippet(file="framework/app/components/Inbox.whip")

## How it works

`notify(users, notification, data)` runs each channel in `via` for each user, in this order:

1. **database** stores `toDatabase(user, data)` (or `data`) with the user's id, the notification's name as `type`, and the time. It must be plain JSON.
2. **mail** sends `toMail(user, data)`, made with `mailMessage(Component, props, options)`, to the user's `email` (or the `to` it names) through [`sendEmail`](/guides/email), so it uses the outbox in tests and development and the email queue when one is set.
3. **push** [publishes](/guides/real-time) on `notifications:<user id>` (or the `topic` of `toPush`), with `{ type, id }` as the detail, where `id` is the stored notification's id. Every live component that `listen`s to that topic renders again.

A user is anything with an `id`, and an `email` for the mail channel. With `queued: true`, `notify` stores one [job](/guides/queues-and-jobs) per user, named `notification:<name>`, and a worker delivers it with retries; the user and data must be plain JSON then.

### The inbox

| Function                           | What it does                                           |
| ---------------------------------- | ------------------------------------------------------ |
| `listNotifications(user, query)`   | The user's notifications, newest first                 |
| `countUnread(user)`                | How many the user has not read                         |
| `markAsRead(user, ids?)`           | Marks the given ids, or all, read; answers how many    |
| `deleteNotifications(user, ids?)`  | Deletes the given ids, or all; answers how many        |

Each takes a user or a user id and answers a promise: `await` it, in a `load` or an action, so an action's change is stored before the component renders again. A stored notification has `id`, `userId`, `type`, `data`, `createdAt` and `readAt` (`null` while unread). The example site has an inbox on `/users/me`.

## Options

`defineNotification({ ... })`:

| Option       | Type                                     | Default       | Example                                  |
| ------------ | ---------------------------------------- | ------------- | ---------------------------------------- |
| `name`       | string, letters, digits and `:._-`       | required      | `"comment.posted"`                       |
| `via`        | list of `"mail"`, `"database"`, `"push"` | required      | `["database", "push"]`                   |
| `queued`     | boolean                                  | `false`       | `true`                                   |
| `toMail`     | `(user, data) => mailMessage(...)`       | required for mail | `mailMessage(Welcome, { name })`     |
| `toDatabase` | `(user, data) => JSON`                   | `data`        | `({ text: "New comment" })`              |
| `toPush`     | `(user, data) => { topic?, detail? }`    | the user's topic, `{ type, id }` | `({ topic: "orders:7" })` |
| `retries`, `backoff`, `timeout` | as for jobs           | as for jobs   |                                          |

`listNotifications(user, { unread, limit, before, type })`: `unread: true` lists only unread ones, `limit` is 1 to 500 (50 by default), `before` (milliseconds) pages back from a `createdAt`, and `type` takes one notification, to list only its entries.

### A typed inbox

Listed with `type`, each entry's `data` has the type `toDatabase` answers, so the template reads `item.data.text` without a cast. Give that type as the third type argument, `defineNotification<Data, User, Stored>`, or leave out all three and annotate the callbacks' parameters, and it is inferred. Without `type`, or for a notification whose stored type was not given, `data` stays `unknown`, as before. The type describes what `toDatabase` answers now: entries stored before you changed it keep their old shape.

`notifications` in `whippet.config.ts`:

::Snippet(file="framework/config-notifications.ts")

`database` is `"memory"`, a SQLite file relative to the project, the app's SQLite database from `defineDatabase` (anything with a `sqlite` handle), or the app's Postgres data object from `defineData({ url: "postgres://..." })`. The default is `"data/whippet.sqlite"` in production and `"memory"` otherwise. In Postgres the table has `bigint` times and `jsonb` data and uses the data object's pool, always on the primary, so every process and machine shares one inbox.

## Security

- The inbox functions only touch the given user's notifications, so ids that come from a request are safe to pass to `markAsRead` and `deleteNotifications`. Take the user from the session, never from the request.
- Push details go to every page that listens to the topic. The default `{ type, id }` carries no content; the page loads the rest through its own guard.
- `toMail`, `toDatabase` and `toPush` run on the server; what they return is all that leaves it.

## Limits

- `notify` tells people, through their channels. To react to something that happened use [`emit`](/guides/events), to run work later use [`enqueue`](/guides/queues-and-jobs), and to refresh open pages use [`publish`](/guides/real-time).
- The table is created with `CREATE TABLE IF NOT EXISTS whippet_notifications`; it is not part of your migrations yet. In Postgres, leave `notificationsModel` out of your models: a migration made from it has `INTEGER` times, too small for milliseconds, and the store refuses such a table with the `ALTER TABLE` that fixes it.
- There is no web push to a phone or a closed browser: push reaches pages that are open.
- Without `queued`, a mail server that is down makes `notify` reject; queue the notification, or the email (`email: { queue: true }`), to retry instead.
