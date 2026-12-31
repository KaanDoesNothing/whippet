// app/listeners/send-welcome.ts
import { defineListener } from "whippet-lang/events";
import { enqueue } from "whippet-lang/jobs";
import { userRegistered } from "../events";
import welcomeEmail from "../jobs/welcome-email";

// Inline: runs inside `emit`, before it resolves.
export default defineListener(userRegistered, async ({ name, email }) => {
  await enqueue(welcomeEmail, { name, email });
});
