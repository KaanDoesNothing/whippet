import type { ApiContext } from "whippet-lang/app";
import Hello from "../emails/Hello.whip";

export async function POST({ ctx }: ApiContext) {
  const sent = await ctx.email.send(Hello, { name: "Ada" }, { to: "ada@example.com" });
  return { subject: sent.message.subject, flags: ctx.flags };
}
