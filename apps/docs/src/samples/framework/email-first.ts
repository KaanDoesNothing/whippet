// whippet.config.ts
import { defineConfig } from "whippet-lang/config";
export default defineConfig({ secret: Bun.env.WHIPPET_SECRET ?? "", email: { from: "Acme <hello@acme.test>" } });

// app/api/signup.ts
import { sendEmail } from "whippet-lang/email";
import Welcome from "./app/emails/Welcome.whip";

export async function POST() {
  await sendEmail(Welcome, { name: "Ada", link: "https://acme.test/confirm/1" }, { to: "ada@example.com" });
  return { sent: true };
}
