/** The notification `__name__`. Send it with `await notify(user, notification, { text })`. */
import { defineNotification } from "whippet-lang/notifications";

export default defineNotification<{ text: string }>({
  name: "__name__",
  via: ["database"],
  toDatabase: (_user, data) => ({ text: data.text }),
});
