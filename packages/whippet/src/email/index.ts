/**
 * `whippet-lang/email` (decisions 0540 to 0546): emails written as `.whip` components, rendered with inlined styles
 * and a plain-text version, and sent through SMTP, an HTTP provider, or an in-memory outbox in tests and
 * development.
 *
 * @example
 * ```ts
 * import { sendEmail } from "whippet-lang/email";
 * import Welcome from "../emails/Welcome.whip";
 *
 * await sendEmail(Welcome, { name: "Ada" }, { to: "ada@example.com" });
 * ```
 */
export { renderEmail, type RenderEmailOptions, type RenderedEmail } from "./render";
export {
  configureMailer,
  defineMailer,
  mailer,
  resolveTransport,
  sendEmail,
  type Mailer,
  type MailerEnvironment,
  type MailerOptions,
  type SendOptions,
  type SentEmail,
  type TransportOption,
} from "./mailer";
export { createMessage, toMime, type EmailMessage, type MessageInput, type MessageLimits } from "./message";
export { formatMailbox, parseMailbox, type AddressInput, type Mailbox } from "./address";
export {
  EmailDeliveryError,
  outboxTransport,
  type Outbox,
  type OutboxEntry,
  type Transport,
  type TransportReceipt,
} from "./transport";
export { smtpTransport, parseSmtpUrl, type SmtpOptions } from "./smtp";
export {
  httpTransport,
  providerTransport,
  PROVIDERS,
  type HttpTransportOptions,
  type Provider,
  type ProviderOptions,
} from "./http";
