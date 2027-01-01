/** Delivers a contact message to the editors' desk, with the visitor as `Reply-To`. */
import { t } from "elysia";
import { sendEmail } from "whippet-lang/email";
import { defineJob } from "whippet-lang/jobs";
import ContactMessage from "../emails/ContactMessage.whip";

/** Where contact messages go. Invented, like everything else here. */
export const DESK = "desk@magazine.example.com";

export default defineJob({
  name: "emails:contact",
  schema: t.Object({ name: t.String(), email: t.String(), message: t.String() }),
  retries: 5,
  backoff: { type: "exponential", delay: "10s" },
  timeout: "30s",
  async run({ name, email, message }) {
    await sendEmail(ContactMessage, { name, email, message }, { to: DESK, replyTo: email, locale: "en" });
  },
});
