// app/jobs/welcome-email.ts
import { t } from "elysia";
import { sendEmail } from "whippet-lang/email";
import { defineJob } from "whippet-lang/jobs";
import Welcome from "../emails/Welcome.whip";

export default defineJob({
  name: "emails:welcome",
  schema: t.Object({ name: t.String(), email: t.String() }),
  // Up to four runs: the first and three retries, 10 s, 20 s and 40 s apart.
  retries: 3,
  backoff: { type: "exponential", delay: "10s" },
  timeout: "30s",
  async run({ name, email }, ctx) {
    await sendEmail(Welcome, { name, link: "https://example.com/start" }, { to: email });
    return { attempt: ctx.attempt };
  },
});
