// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  email: {
    from: "Acme <hello@acme.test>",
    replyTo: "support@acme.test",
    // A URL, a provider, or a transport object; defaults to WHIPPET_EMAIL_TRANSPORT.
    transport: { provider: "postmark", apiKey: Bun.env.POSTMARK_TOKEN ?? "" },
    // Tries after a timeout, an SMTP 4xx reply or HTTP 429/5xx, waiting about 1 s, then 4 s.
    retries: 2,
    // `send` stores the message under email:queue:* and a worker delivers it.
    queue: { interval: "30s", retries: 7 },
    maxSize: "5mb",
  },
});
