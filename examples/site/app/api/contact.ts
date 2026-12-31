/**
 * `POST /api/contact`: the contact form without JavaScript (decision 0452). A refused post goes back to the form
 * with its messages and values; an accepted one redirects, so reloading never sends it twice.
 */
import type { ApiContext } from "whippet-lang/app";
import { contact } from "../forms";
import { receive } from "../inbox";

export async function POST({ body, redirect }: ApiContext) {
  // Elysia has parsed the form post; the form checks it exactly as the live action checks its state.
  const result = await contact.parse(body);
  if (!result.ok) return contact.retry(result, "/contact");
  receive(result.data);
  return redirect("/contact?sent=1");
}
