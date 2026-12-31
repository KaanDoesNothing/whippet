/**
 * Sends the sign-up confirmation email on a worker (decision 0570), so the sign-up answers at once and a mail
 * server that is down is retried with backoff instead of failing the request.
 */
import { t } from "elysia";
import { sendEmail } from "whippet-lang/email";
import { defineJob } from "whippet-lang/jobs";
import ConfirmSignup from "../emails/ConfirmSignup.whip";

export default defineJob({
  name: "emails:confirm-signup",
  schema: t.Object({ name: t.String(), email: t.String(), link: t.String() }),
  retries: 5,
  backoff: { type: "exponential", delay: "10s" },
  timeout: "30s",
  async run({ name, email, link }) {
    await sendEmail(ConfirmSignup, { name, link }, { to: email });
  },
});
