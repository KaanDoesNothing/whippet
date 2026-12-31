// The model's schema is the form's schema: pick the columns a visitor may set
import { defineForm } from "whippet-lang/forms";
import db from "./data-db";
import { users } from "./data-models";

export const profile = defineForm(users.pick("name", "bio"));

export async function save(request: Request, userId: number) {
  const result = await profile.parse(request);
  if (!result.ok) return profile.retry(result, "/settings");
  await db.users.update(userId, result.data);
  return Response.redirect("/settings", 303);
}
