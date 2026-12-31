/**
 * `POST /api/profile`: the profile form, with or without JavaScript (decision 0452). A refused post goes back to
 * the settings page with its messages and values; an accepted one redirects, so reloading never sends it twice.
 */
import type { ApiContext } from "whippet-lang/app";
import { profile } from "../forms";

export async function POST({ body, redirect }: ApiContext) {
  const result = await profile.parse(body);
  if (!result.ok) return profile.retry(result, "/settings");
  return redirect("/settings?saved=1");
}
