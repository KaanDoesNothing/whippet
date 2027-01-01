/**
 * Notifications (decisions 0577 and 0578): one message to a user over several channels. `mail` sends an email
 * through the app's mailer, `database` stores it for an inbox, and `push` publishes it on the real-time hub, so a
 * live inbox component listening to `notifications:<user id>` renders again.
 */
import { t } from "elysia";
import { sendEmail, type SendOptions } from "../email/mailer";
import type { AddressInput } from "../email/address";
import { defineJob, type Backoff, type Job } from "../jobs/define";
import { enqueue, jobsNow } from "../jobs/enqueue";
import { assertJson } from "../live/json";
import { publish } from "../realtime/hub";
import type { Component } from "../server/component";
import type { DurationString } from "../session/duration";
import { memoryNotifications, type InboxQuery, type NotificationStore, type StoredNotification } from "./store";

/** Carries the type of what `toDatabase` answers; never set at run time (decision 0903). */
declare const stored: unique symbol;

/**
 * Who receives notifications: anything with an `id`, and an `email` for the mail channel.
 *
 * @example
 * ```ts
 * const user: Notifiable = { id: 42, email: "ada@example.com" };
 * ```
 */
export interface Notifiable {
  readonly id: string | number;
  readonly email?: string | null;
}

/**
 * A channel.
 *
 * @example
 * ```ts
 * const via: Channel[] = ["mail", "database", "push"];
 * ```
 */
export type Channel = "mail" | "database" | "push";

/**
 * An email for the mail channel, made with {@link mailMessage}.
 *
 * @example
 * ```ts
 * const message: MailMessage = mailMessage(InvoicePaid, { amount: 12 });
 * ```
 */
export interface MailMessage {
  /** Sends it, to `to` unless the message names its own recipient. */
  readonly send: (to: AddressInput) => Promise<unknown>;
}

/**
 * The email of a notification: a `.whip` email component, its props, and `sendEmail` options. `to` defaults to the
 * user's `email`.
 *
 * @example
 * ```ts
 * toMail: (user, data) => mailMessage(InvoicePaid, { name: user.name, amount: data.amount }),
 * ```
 */
export function mailMessage<Props>(
  template: Component<Props>,
  props: Props,
  options: Omit<SendOptions, "to"> & { readonly to?: SendOptions["to"] } = {},
): MailMessage {
  return Object.freeze({
    send: (to: AddressInput) => sendEmail(template, props, { ...options, to: options.to ?? to }),
  });
}

/**
 * What the push channel publishes: the topic (default `notifications:<user id>`) and the detail (default
 * `{ type, id }`, with the stored notification's id when `database` is a channel too).
 *
 * @example
 * ```ts
 * const push: PushMessage = { topic: "orders:7", detail: { status: "shipped" } };
 * ```
 */
export interface PushMessage {
  readonly topic?: string;
  readonly detail?: unknown;
}

/**
 * What {@link defineNotification} takes.
 *
 * @example
 * ```ts
 * const definition: NotificationDefinition<{ amount: number }> = { name: "invoice.paid", via: ["database"], toDatabase: (_, data) => data };
 * ```
 */
export interface NotificationDefinition<Data = undefined, User extends Notifiable = Notifiable, Stored = unknown> {
  /** Unique name, stored as the notification's `type`, such as `invoice.paid`. */
  readonly name: string;
  readonly via: readonly Channel[];
  /** Deliver on a worker (as the job `notification:<name>`) instead of inside `notify`. Default `false`. */
  readonly queued?: boolean;
  readonly retries?: number;
  readonly backoff?: Backoff;
  readonly timeout?: number | DurationString;
  readonly toMail?: (user: User, data: Data) => MailMessage;
  /** JSON kept for the inbox. Default `data`. Its type is what a typed inbox lists (`{ type: notification }`). */
  readonly toDatabase?: (user: User, data: Data) => Stored;
  readonly toPush?: (user: User, data: Data) => PushMessage;
}

/**
 * A defined notification.
 *
 * @example
 * ```ts
 * const paid: Notification<{ amount: number }> = defineNotification({ name: "invoice.paid", via: ["database"] });
 * ```
 */
export interface Notification<Data = undefined, User extends Notifiable = Notifiable, Stored = unknown> {
  readonly name: string;
  /** Type only: what `toDatabase` answers, so `listNotifications(user, { type })` is typed. */
  readonly [stored]?: Stored;
  readonly via: readonly Channel[];
  readonly queued: boolean;
  /** Delivers to one user now, over every channel. */
  readonly deliver: (user: User, data: Data) => Promise<void>;
  /** The job that delivers it on a worker, when `queued`. */
  readonly job: Job<typeof QUEUED_NOTIFICATION> | null;
}

/** The payload of a queued notification: the user (JSON) and the data. */
const QUEUED_NOTIFICATION = t.Object({ user: t.Object({ id: t.Union([t.String(), t.Number()]) }), data: t.Unknown() });

const STORE = Symbol.for("whippet.notifications.store");

/**
 * Makes `store` where the database channel writes and the inbox API reads (the engine calls it at startup).
 *
 * @example
 * ```ts
 * configureNotifications(sqliteNotifications("data/whippet.sqlite"));
 * ```
 */
export function configureNotifications(store: NotificationStore): void {
  Reflect.set(globalThis, STORE, store);
}

/**
 * The process's notification store: memory until the app configures one.
 *
 * @example
 * ```ts
 * await notificationStore().countUnread("42");
 * ```
 */
export function notificationStore(): NotificationStore {
  const existing: unknown = Reflect.get(globalThis, STORE);
  // Only configureNotifications writes the symbol, always with a store.
  if (existing !== undefined) return existing as NotificationStore;
  const store = memoryNotifications();
  configureNotifications(store);
  return store;
}

const CHANNELS: readonly Channel[] = ["mail", "database", "push"];
const NAME = /^[A-Za-z0-9][\w:.-]{0,99}$/;

/**
 * Declares a notification: its channels and what each sends. Put it in `app/notifications/<name>.ts` (imported at
 * startup, so a worker finds a queued one) and send it with `notify`.
 *
 * @example
 * ```ts
 * // app/notifications/comment-posted.ts
 * import { defineNotification, mailMessage } from "whippet-lang/notifications";
 * import CommentPosted from "../emails/CommentPosted.whip";
 *
 * export default defineNotification<{ post: string; author: string }>({
 *   name: "comment.posted",
 *   via: ["mail", "database", "push"],
 *   toMail: (user, data) => mailMessage(CommentPosted, data),
 *   toDatabase: (user, data) => ({ text: `${data.author} commented on ${data.post}` }),
 * });
 * ```
 */
export function defineNotification<Data = undefined, User extends Notifiable = Notifiable, Stored = unknown>(
  definition: NotificationDefinition<Data, User, Stored>,
): Notification<Data, User, Stored> {
  const label = `defineNotification(${JSON.stringify(definition.name)})`;
  if (typeof definition.name !== "string" || !NAME.test(definition.name)) {
    throw new TypeError(`${label}: \`name\` must be letters, digits and ":._-", such as "invoice.paid".`);
  }
  if (definition.via.length === 0 || definition.via.some((channel) => !CHANNELS.includes(channel))) {
    throw new TypeError(`${label}: \`via\` lists one or more of "mail", "database" and "push".`);
  }
  if (definition.via.includes("mail") && definition.toMail === undefined) {
    throw new TypeError(`${label}: the mail channel needs \`toMail(user, data)\` returning mailMessage(...).`);
  }
  const deliver = async (user: User, data: Data): Promise<void> => {
    const userId = String(user.id);
    let stored: StoredNotification | null = null;
    if (definition.via.includes("database")) {
      const content = definition.toDatabase === undefined ? (data ?? null) : definition.toDatabase(user, data);
      assertJson(content, `${label} toDatabase`);
      stored = {
        id: crypto.randomUUID(),
        userId,
        type: definition.name,
        data: content,
        createdAt: jobsNow(),
        readAt: null,
      };
      await notificationStore().add(stored);
    }
    if (definition.via.includes("mail") && definition.toMail !== undefined) {
      const message = definition.toMail(user, data);
      if (typeof user.email !== "string" || user.email === "") {
        throw new TypeError(`${label}: user ${userId} has no \`email\` for the mail channel.`);
      }
      await message.send(user.email);
    }
    if (definition.via.includes("push")) {
      const push = definition.toPush?.(user, data) ?? {};
      await publish(
        push.topic ?? `notifications:${userId}`,
        push.detail ?? { type: definition.name, id: stored?.id ?? null },
      );
    }
  };
  const job =
    definition.queued === true
      ? defineJob({
          name: `notification:${definition.name}`,
          schema: QUEUED_NOTIFICATION,
          ...(definition.retries === undefined ? {} : { retries: definition.retries }),
          ...(definition.backoff === undefined ? {} : { backoff: definition.backoff }),
          ...(definition.timeout === undefined ? {} : { timeout: definition.timeout }),
          // The payload was the user and data `notify` checked as JSON; the caller's types describe them.
          run: ({ user, data }) => deliver(user as User, data as Data),
        })
      : null;
  return Object.freeze({ name: definition.name, via: definition.via, queued: job !== null, deliver, job });
}

/**
 * Sends `notification` to one user or several. A queued notification is stored as one job per user (the user
 * must be plain JSON then); otherwise every channel runs before `notify` resolves.
 *
 * @example
 * ```ts
 * import { notify } from "whippet-lang/notifications";
 * import commentPosted from "../notifications/comment-posted";
 *
 * await notify(author, commentPosted, { post: "Hello", author: "Ada" });
 * ```
 */
export async function notify<Data, User extends Notifiable>(
  users: User | readonly User[],
  notification: Notification<Data, User>,
  ...data: Data extends undefined ? [data?: Data] : [data: Data]
): Promise<void> {
  // A tuple of at most one item: the data, or nothing for notifications without data.
  const value = data[0] as Data;
  // `users` is either one user or an array of them.
  const list: readonly User[] = Array.isArray(users) ? (users as readonly User[]) : [users as User];
  for (const user of list) {
    if (notification.job === null) {
      await notification.deliver(user, value);
      continue;
    }
    assertJson({ user, data: value ?? null }, `notify(${JSON.stringify(notification.name)})`);
    await enqueue(notification.job, { user, data: value ?? null });
  }
}

const idOf = (user: Notifiable | string | number): string =>
  typeof user === "object" ? String(user.id) : String(user);

/**
 * Which notifications to list: an {@link InboxQuery}, and `type`, one notification, to list only that kind, with
 * `data` typed as its `toDatabase` answers (decision 0903).
 *
 * @example
 * ```ts
 * const query: InboxFilter<{ text: string }> = { unread: true, type: commentPosted };
 * ```
 */
export interface InboxFilter<Stored = unknown> extends InboxQuery {
  readonly type?: Notification<never, never, Stored>;
}

/**
 * A user's notifications, newest first. With `type`, only that notification's, with `data` typed.
 *
 * @example
 * ```ts
 * const unread = await listNotifications(ctx.session.data.userId, { unread: true, limit: 20 });
 * const comments = await listNotifications(user, { type: commentPosted }); // data: { text: string; link: string }
 * ```
 */
export async function listNotifications<Stored = unknown>(
  user: Notifiable | string | number,
  query: InboxFilter<Stored> = {},
): Promise<StoredNotification<Stored>[]> {
  const { type, ...rest } = query;
  const items = await notificationStore().list(idOf(user), type === undefined ? rest : { ...rest, type: type.name });
  // Rows of one type hold what its toDatabase answered (checked as JSON when stored); other rows are `unknown`.
  return items as StoredNotification<Stored>[];
}

/**
 * How many notifications a user has not read.
 *
 * @example
 * ```ts
 * const badge = await countUnread(user);
 * ```
 */
export async function countUnread(user: Notifiable | string | number): Promise<number> {
  return notificationStore().countUnread(idOf(user));
}

/**
 * Marks a user's notifications read: the given ids, or all. Only that user's are touched, so ids from a request
 * are safe to pass. Answers how many changed.
 *
 * @example
 * ```ts
 * await markAsRead(user, [id]);
 * await markAsRead(user); // all
 * ```
 */
export async function markAsRead(user: Notifiable | string | number, ids?: readonly string[]): Promise<number> {
  return notificationStore().markRead(idOf(user), ids ?? null, jobsNow());
}

/**
 * Deletes a user's notifications: the given ids, or all. Answers how many.
 *
 * @example
 * ```ts
 * await deleteNotifications(user, [id]);
 * ```
 */
export async function deleteNotifications(
  user: Notifiable | string | number,
  ids?: readonly string[],
): Promise<number> {
  return notificationStore().remove(idOf(user), ids ?? null);
}
