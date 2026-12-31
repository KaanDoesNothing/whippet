/**
 * Queues the confirmation email when someone signs up (decision 0576). The key makes a double submit queue one
 * email, not two.
 */
import { defineListener } from "whippet-lang/events";
import { enqueue } from "whippet-lang/jobs";
import { signedUp } from "../events";
import confirmEmail from "../jobs/confirm-email";

export default defineListener(signedUp, async (payload) => {
  await enqueue(confirmEmail, payload, { key: `confirm:${payload.email}` });
});
