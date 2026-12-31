/**
 * A notification the inbox sends to its own visitor (decision 0577), to show the round trip: it is kept in the
 * inbox and pushed on `notifications:<user id>`, so every open page with the Inbox component renders again. A real
 * app calls `notify` from an action, a listener or a job ("Your export is ready", "New comment").
 */
import { defineNotification } from "whippet-lang/notifications";

export default defineNotification<{ at: string }>({
  name: "inbox.hello",
  via: ["database", "push"],
  toDatabase: (_, { at }) => ({ text: `Hello from the server at ${at}.` }),
});
