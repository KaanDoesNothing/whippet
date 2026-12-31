// app/api/register.ts
import type { ApiContext } from "whippet-lang/app";
import { emit } from "whippet-lang/events";
import { userRegistered } from "../events";

export async function POST({ redirect }: ApiContext) {
  const user = { id: 42, name: "Ada", email: "ada@example.com" };
  await emit(userRegistered, { userId: user.id, name: user.name, email: user.email });
  return redirect("/welcome");
}
