/**
 * `POST /api/newsletter`: signs an address up and queues the confirmation email. The answer is the same whether
 * the address was new, pending or already confirmed, so the form does not tell strangers who reads the magazine.
 */
import type { ApiContext } from "whippet-lang/app";
import { locale, localePath } from "whippet-lang/i18n";
import { enqueue } from "whippet-lang/jobs";
import { newsletter } from "../../app/forms";
import confirmSubscription from "../../app/jobs/confirm-subscription";
import { subscribe } from "../../app/newsletter";

export async function POST({ body, redirect }: ApiContext) {
  const result = await newsletter.parse(body);
  if (!result.ok) return newsletter.retry(result, localePath("/newsletter"));
  const token = await subscribe(result.data.email, locale());
  if (token !== null) {
    // The key stops a double submit from sending two emails.
    await enqueue(
      confirmSubscription,
      { email: result.data.email, locale: locale(), token },
      { key: `newsletter:${token}` },
    );
  }
  return redirect(localePath("/newsletter?sent=1"));
}
