import type { StoredNotification } from "whippet-lang/notifications";

/** The line the inbox shows for a notification: its `text`, else its type. */
export function inboxText(item: StoredNotification): string {
  const data: unknown = item.data;
  const text: unknown = typeof data === "object" && data !== null ? Reflect.get(data, "text") : undefined;
  return typeof text === "string" ? text : item.type;
}
