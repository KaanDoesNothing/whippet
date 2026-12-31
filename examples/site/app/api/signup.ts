/**
 * `POST /api/signup`: emits `user.signed-up`, whose listener queues the confirmation email as a job (decisions 0546,
 * 0570 and 0576), behind the `signup` feature flag. Under `whippet dev` and in tests the email lands in the outbox.
 */
import type { ApiContext } from "whippet-lang/app";
import { signup } from "../forms";
import { emit } from "whippet-lang/events";
import { signedUp } from "../events";

export async function POST({ body, ctx, request, notFound, redirect }: ApiContext) {
  if (!ctx.flags.signup) return notFound();
  const result = await signup.parse(body);
  if (!result.ok) return signup.retry(result, "/");
  // A real app stores the token with the address and checks it when the link is opened.
  const link = new URL(`/?confirmed=${crypto.randomUUID()}`, request.url).href;
  // app/listeners/send-confirmation.ts queues the email as a job (decisions 0570 and 0576).
  await emit(signedUp, { name: result.data.name, email: result.data.email, link });
  return redirect("/?signup=sent");
}
