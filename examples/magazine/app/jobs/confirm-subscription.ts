/** Emails the newsletter confirmation link, in the language the visitor signed up in. */
import { t } from "elysia";
import { siteUrl } from "whippet-lang/app";
import { sendEmail } from "whippet-lang/email";
import { defineJob } from "whippet-lang/jobs";
import ConfirmSubscription from "../emails/ConfirmSubscription.whip";
import { pathIn } from "../magazine";

export default defineJob({
  name: "emails:confirm-subscription",
  schema: t.Object({ email: t.String(), locale: t.String(), token: t.String() }),
  retries: 5,
  backoff: { type: "exponential", delay: "10s" },
  timeout: "30s",
  async run({ email, locale, token }) {
    // A job has no request: the link is absolute, from site.url, and the locale is passed on.
    const link = siteUrl(pathIn(locale, `/newsletter/confirm?token=${token}`));
    await sendEmail(ConfirmSubscription, { link }, { to: email, locale });
  },
});
