// app/api/welcome.ts
import type { ApiContext } from "whippet-lang/app";
import { enqueue } from "whippet-lang/jobs";
import welcomeEmail from "../jobs/welcome-email";

export async function POST({ redirect }: ApiContext) {
  const user = { name: "Ada", email: "ada@example.com" };
  // Stored at once; a worker sends it. The key makes a double submit queue one email.
  await enqueue(welcomeEmail, user, { key: `welcome:${user.email}` });
  // Later, on another queue, ahead of other due jobs.
  await enqueue(welcomeEmail, user, { delay: "1d", queue: "mail", priority: 10 });
  return redirect("/welcome");
}
