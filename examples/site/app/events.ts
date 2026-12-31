/**
 * The site's events (decision 0576). The sign-up route emits `signedUp`; app/listeners reacts to it.
 */
import { t } from "elysia";
import { defineEvent } from "whippet-lang/events";

export const signedUp = defineEvent(
  "user.signed-up",
  t.Object({ name: t.String(), email: t.String(), link: t.String() }),
);
