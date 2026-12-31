/** A plain form post: redirect after post, and back to the form with its messages when refused. */
import type { ApiContext } from "../../../../../src/app";
import { contact } from "../forms";

export async function POST({ body }: ApiContext) {
  const result = await contact.parse(body);
  if (!result.ok) return contact.retry(result, "/contact");
  const saved = result.data.avatar === undefined ? "none" : await result.data.avatar.save({ prefix: "avatars" });
  return new Response(null, { status: 303, headers: { location: `/thanks?avatar=${saved}` } });
}
