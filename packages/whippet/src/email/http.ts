/**
 * HTTP transports (decision 0545): a generic adapter that POSTs a message to a provider's API, and ready-made ones
 * for Resend, Postmark, SendGrid and Mailgun, written against their public HTTP APIs with `fetch`, so no SDK is
 * needed. Amazon SES is reached through its SMTP interface (`smtp://` URL), which avoids request signing here.
 */
import { formatMailbox, type Mailbox } from "./address";
import type { EmailMessage } from "./message";
import { parseDuration, type DurationString } from "../session/duration";
import { EmailDeliveryError, type Transport, type TransportReceipt } from "./transport";

/**
 * Options of {@link httpTransport}.
 *
 * @example
 * ```ts
 * const options: HttpTransportOptions = {
 *   name: "acme-mail",
 *   url: "https://mail.acme.test/v1/send",
 *   headers: { authorization: `Bearer ${Bun.env.ACME_MAIL_KEY}` },
 *   body: (message) => ({ to: message.to.map((m) => m.address), subject: message.subject, html: message.html }),
 * };
 * ```
 */
export interface HttpTransportOptions {
  readonly name: string;
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** The request body: an object is sent as JSON, `URLSearchParams` or `FormData` as a form. */
  readonly body: (message: EmailMessage) => unknown;
  /** The message id from the provider's answer. Defaults to an `id` field of a JSON answer. */
  readonly id?: (response: Response, json: unknown) => string | null;
  /** How long to wait for the answer: seconds, or a string such as `"30s"`. Defaults to 30 seconds. */
  readonly timeout?: number | DurationString;
  /** Replaced in tests. Defaults to the global `fetch`. */
  readonly fetch?: (request: Request) => Promise<Response>;
}

function field(json: unknown, name: string): string | null {
  const value: unknown = typeof json === "object" && json !== null ? Reflect.get(json, name) : undefined;
  return typeof value === "string" ? value : null;
}

/**
 * A transport that POSTs each message to an HTTP API. Answers 429 and 5xx, timeouts and network failures are
 * transient (retried); other non-2xx answers are not. Error messages include the status and at most 300
 * characters of the answer, never the request's headers.
 *
 * @example
 * ```ts
 * const transport = httpTransport({ name: "acme", url: "https://mail.acme.test/send", body: (m) => ({ subject: m.subject }) });
 * ```
 */
export function httpTransport(options: HttpTransportOptions): Transport {
  const send = options.fetch ?? ((request: Request) => fetch(request));
  const timeout = parseDuration(options.timeout ?? 30, `${options.name} transport timeout`) * 1000;
  return {
    name: options.name,
    async send(message): Promise<TransportReceipt> {
      const payload = options.body(message);
      const form = payload instanceof URLSearchParams || payload instanceof FormData;
      const request = new Request(options.url, {
        method: "POST",
        headers: {
          ...(form ? {} : { "content-type": "application/json" }),
          accept: "application/json",
          ...options.headers,
        },
        body: form ? payload : JSON.stringify(payload),
        signal: AbortSignal.timeout(timeout),
      });
      let response: Response;
      try {
        response = await send(request);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new EmailDeliveryError(`${options.name}: ${reason}`, { transient: true, cause: error });
      }
      const text = await response.text();
      if (!response.ok) {
        throw new EmailDeliveryError(`${options.name}: ${String(response.status)} ${text.slice(0, 300)}`, {
          transient: response.status === 429 || response.status >= 500,
        });
      }
      let json: unknown = null;
      try {
        json = text === "" ? null : JSON.parse(text);
      } catch {
        // Not JSON: the id comes from the headers, if at all.
      }
      return { id: options.id === undefined ? field(json, "id") : options.id(response, json) };
    },
  };
}

/**
 * Options shared by the provider transports.
 *
 * @example
 * ```ts
 * const options: ProviderOptions = { apiKey: Bun.env.RESEND_API_KEY ?? "" };
 * ```
 */
export interface ProviderOptions {
  readonly apiKey: string;
  /** Mailgun only: the sending domain, such as `mg.acme.test`. */
  readonly domain?: string;
  /** Mailgun only: `"eu"` for the EU region. */
  readonly region?: "us" | "eu";
  /** Postmark only: the message stream. Defaults to `"outbound"`. */
  readonly stream?: string;
  /** How long to wait for the answer: seconds, or a string such as `"30s"`. Defaults to 30 seconds. */
  readonly timeout?: number | DurationString;
  readonly fetch?: (request: Request) => Promise<Response>;
}

/**
 * The providers {@link providerTransport} knows.
 *
 * @example
 * ```ts
 * PROVIDERS.includes("resend"); // true
 * ```
 */
export const PROVIDERS = ["resend", "postmark", "sendgrid", "mailgun"] as const;

/**
 * One of {@link PROVIDERS}.
 *
 * @example
 * ```ts
 * const provider: Provider = "postmark";
 * ```
 */
export type Provider = (typeof PROVIDERS)[number];

const list = (mailboxes: readonly Mailbox[]): string[] => mailboxes.map(formatMailbox);
const sendgridAddress = (mailbox: Mailbox): { email: string; name?: string } =>
  mailbox.name === null ? { email: mailbox.address } : { email: mailbox.address, name: mailbox.name };

function common(name: Provider, options: ProviderOptions): Pick<HttpTransportOptions, "name" | "timeout" | "fetch"> {
  return {
    name,
    ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  };
}

/**
 * A transport for a known provider's HTTP API.
 *
 * @example
 * ```ts
 * const transport = providerTransport("resend", { apiKey: Bun.env.RESEND_API_KEY ?? "" });
 * const eu = providerTransport("mailgun", { apiKey: key, domain: "mg.acme.test", region: "eu" });
 * ```
 */
export function providerTransport(provider: Provider, options: ProviderOptions): Transport {
  if (options.apiKey === "") {
    throw new TypeError(`whippet: email: the ${provider} API key is empty. Set it in the environment.`);
  }
  switch (provider) {
    case "resend":
      return httpTransport({
        ...common(provider, options),
        url: "https://api.resend.com/emails",
        headers: { authorization: `Bearer ${options.apiKey}` },
        body: (message) => ({
          from: formatMailbox(message.from),
          to: list(message.to),
          ...(message.cc.length === 0 ? {} : { cc: list(message.cc) }),
          ...(message.bcc.length === 0 ? {} : { bcc: list(message.bcc) }),
          ...(message.replyTo === null ? {} : { reply_to: formatMailbox(message.replyTo) }),
          subject: message.subject,
          html: message.html,
          text: message.text,
          ...(Object.keys(message.headers).length === 0 ? {} : { headers: message.headers }),
        }),
      });
    case "postmark":
      return httpTransport({
        ...common(provider, options),
        url: "https://api.postmarkapp.com/email",
        headers: { "x-postmark-server-token": options.apiKey },
        body: (message) => ({
          From: formatMailbox(message.from),
          To: list(message.to).join(", "),
          ...(message.cc.length === 0 ? {} : { Cc: list(message.cc).join(", ") }),
          ...(message.bcc.length === 0 ? {} : { Bcc: list(message.bcc).join(", ") }),
          ...(message.replyTo === null ? {} : { ReplyTo: formatMailbox(message.replyTo) }),
          Subject: message.subject,
          HtmlBody: message.html,
          TextBody: message.text,
          MessageStream: options.stream ?? "outbound",
          Headers: Object.entries(message.headers).map(([Name, Value]) => ({ Name, Value })),
        }),
        id: (_, json) => field(json, "MessageID"),
      });
    case "sendgrid":
      return httpTransport({
        ...common(provider, options),
        url: "https://api.sendgrid.com/v3/mail/send",
        headers: { authorization: `Bearer ${options.apiKey}` },
        body: (message) => ({
          personalizations: [
            {
              to: message.to.map(sendgridAddress),
              ...(message.cc.length === 0 ? {} : { cc: message.cc.map(sendgridAddress) }),
              ...(message.bcc.length === 0 ? {} : { bcc: message.bcc.map(sendgridAddress) }),
            },
          ],
          from: sendgridAddress(message.from),
          ...(message.replyTo === null ? {} : { reply_to: sendgridAddress(message.replyTo) }),
          subject: message.subject,
          content: [
            { type: "text/plain", value: message.text },
            { type: "text/html", value: message.html },
          ],
          ...(Object.keys(message.headers).length === 0 ? {} : { headers: message.headers }),
        }),
        // SendGrid answers 202 with an empty body and the id in a header.
        id: (response) => response.headers.get("x-message-id"),
      });
    case "mailgun": {
      if (options.domain === undefined || options.domain === "") {
        throw new TypeError(
          "whippet: email: mailgun needs the sending domain. Pass `domain` or use mailgun://key@domain.",
        );
      }
      const host = options.region === "eu" ? "api.eu.mailgun.net" : "api.mailgun.net";
      return httpTransport({
        ...common(provider, options),
        url: `https://${host}/v3/${encodeURIComponent(options.domain)}/messages`,
        headers: { authorization: `Basic ${Buffer.from(`api:${options.apiKey}`).toString("base64")}` },
        body: (message) => {
          const form = new FormData();
          form.set("from", formatMailbox(message.from));
          for (const to of list(message.to)) form.append("to", to);
          for (const cc of list(message.cc)) form.append("cc", cc);
          for (const bcc of list(message.bcc)) form.append("bcc", bcc);
          if (message.replyTo !== null) form.set("h:Reply-To", formatMailbox(message.replyTo));
          for (const [name, value] of Object.entries(message.headers)) form.set(`h:${name}`, value);
          form.set("subject", message.subject);
          form.set("text", message.text);
          form.set("html", message.html);
          return form;
        },
      });
    }
  }
}
