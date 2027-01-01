/**
 * `POST /api/contact`: the contact form. The message goes to the editors from a job, so a slow or failing mail
 * server never holds up the visitor; an accepted post redirects, so reloading never sends it twice.
 */
import type { ApiContext } from "whippet-lang/app";
import { localePath } from "whippet-lang/i18n";
import { enqueue } from "whippet-lang/jobs";
import { contact } from "../../app/forms";
import contactMessage from "../../app/jobs/contact-message";

export async function POST({ body, redirect }: ApiContext) {
  const result = await contact.parse(body);
  // Back to the form in the language of the page that posted it.
  if (!result.ok) return contact.retry(result, localePath("/contact"));
  await enqueue(contactMessage, result.data);
  return redirect(localePath("/contact?sent=1"));
}
