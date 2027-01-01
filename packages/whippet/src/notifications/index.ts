/**
 * `whippet-lang/notifications` (decisions 0577 and 0578): one message to a user over mail, a database inbox and
 * real-time push, with an inbox API to list and mark them read.
 *
 * @example
 * ```ts
 * import { notify } from "whippet-lang/notifications";
 * import commentPosted from "../notifications/comment-posted";
 *
 * await notify(author, commentPosted, { post: "Hello", author: "Ada" });
 * ```
 */
export {
  countUnread,
  defineNotification,
  deleteNotifications,
  listNotifications,
  mailMessage,
  markAsRead,
  notify,
  type Channel,
  type MailMessage,
  type Notifiable,
  type InboxFilter,
  type Notification,
  type NotificationDefinition,
  type PushMessage,
} from "./notify";
export type { InboxQuery, StoredNotification } from "./store";
export { notificationsModel } from "./model";
export type { NotificationsOptions } from "./config";
