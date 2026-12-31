// Mailers outside the app's config: a script, a worker, a second sender.
import { defineMailer, httpTransport, providerTransport, smtpTransport } from "whippet-lang/email";

export const smtp = defineMailer({
  from: "Acme <hello@acme.test>",
  transport: smtpTransport({
    host: "smtp.example.com",
    port: 587,
    user: "apikey",
    password: Bun.env.SMTP_PASSWORD ?? "",
    timeout: "10s",
  }),
});

export const resend = defineMailer({
  from: "Acme <hello@acme.test>",
  transport: providerTransport("resend", { apiKey: Bun.env.RESEND_API_KEY ?? "" }),
});

// Any other provider: describe its request.
export const custom = defineMailer({
  from: "Acme <hello@acme.test>",
  transport: httpTransport({
    name: "acme-mail",
    url: "https://mail.acme.test/v1/send",
    headers: { authorization: `Bearer ${Bun.env.ACME_MAIL_KEY ?? ""}` },
    body: (message) => ({
      from: message.from.address,
      to: message.to.map((mailbox) => mailbox.address),
      subject: message.subject,
      html: message.html,
      text: message.text,
    }),
  }),
});
