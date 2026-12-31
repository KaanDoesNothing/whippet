/**
 * The message a transport sends (decision 0542), checked once when it is made, and its MIME form for SMTP: headers,
 * a `multipart/alternative` body with the text and HTML parts in base64, and the limits every transport shares.
 */
import { formatSize } from "../server/size";
import {
  checkHeaderText,
  encodeHeaderText,
  formatMailbox,
  parseMailbox,
  parseMailboxes,
  type AddressInput,
  type Mailbox,
} from "./address";

/**
 * A checked email, ready for a transport. Every address and header value has passed the injection checks.
 *
 * @example
 * ```ts
 * const message: EmailMessage = createMessage({ from: "a@x.test", to: "b@x.test", subject: "Hi", html: "<p>Hi</p>", text: "Hi" });
 * ```
 */
export interface EmailMessage {
  readonly from: Mailbox;
  readonly to: readonly Mailbox[];
  readonly cc: readonly Mailbox[];
  readonly bcc: readonly Mailbox[];
  readonly replyTo: Mailbox | null;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  /** Extra headers, such as `List-Unsubscribe`; names checked, values free of line breaks. */
  readonly headers: Readonly<Record<string, string>>;
}

/**
 * What {@link createMessage} takes.
 *
 * @example
 * ```ts
 * const input: MessageInput = { from: "Acme <hi@acme.test>", to: ["ada@example.com"], subject: "Hi", html, text };
 * ```
 */
export interface MessageInput {
  readonly from: AddressInput;
  readonly to: AddressInput | readonly AddressInput[];
  readonly cc?: AddressInput | readonly AddressInput[];
  readonly bcc?: AddressInput | readonly AddressInput[];
  readonly replyTo?: AddressInput;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly headers?: Readonly<Record<string, string>>;
}

/**
 * Limits of {@link createMessage}.
 *
 * @example
 * ```ts
 * const limits: MessageLimits = { maxSize: 10 * 1024 * 1024, maxRecipients: 50 };
 * ```
 */
export interface MessageLimits {
  /** Largest message in bytes, HTML and text together. */
  readonly maxSize: number;
  /** Most recipients across `to`, `cc` and `bcc`. */
  readonly maxRecipients: number;
}

/** The default limits: 10 MB and 50 recipients. */
export const DEFAULT_LIMITS: MessageLimits = { maxSize: 10 * 1024 * 1024, maxRecipients: 50 };

const MAX_SUBJECT = 500;
// Headers the message writes itself; setting them through `headers` would duplicate or contradict them.
const RESERVED = new Set([
  "from",
  "to",
  "cc",
  "bcc",
  "reply-to",
  "subject",
  "date",
  "message-id",
  "mime-version",
  "content-type",
  "content-transfer-encoding",
  "sender",
  "return-path",
]);

/**
 * Checks and assembles a message. Throws a `TypeError` naming the field for a line break in any header value, a
 * bad address, a reserved or malformed header name, no recipients, or a message over the limits.
 *
 * @example
 * ```ts
 * createMessage({ from: "hi@acme.test", to: "ada@example.com", subject: "Welcome", html: "<p>Hi</p>", text: "Hi" });
 * ```
 */
export function createMessage(input: MessageInput, limits: MessageLimits = DEFAULT_LIMITS): EmailMessage {
  const to = parseMailboxes(input.to);
  const cc = parseMailboxes(input.cc);
  const bcc = parseMailboxes(input.bcc);
  const count = to.length + cc.length + bcc.length;
  if (count === 0) throw new TypeError("whippet: email: the message has no recipients. Pass `to`.");
  if (count > limits.maxRecipients) {
    throw new TypeError(
      `whippet: email: the message has ${String(count)} recipients, more than ${String(limits.maxRecipients)}. ` +
        "Send one message per recipient.",
    );
  }
  const subject = checkHeaderText("the subject", input.subject).trim();
  if (subject === "")
    throw new TypeError("whippet: email: the subject is empty. Pass `subject` or add a `title` element.");
  if (subject.length > MAX_SUBJECT) {
    throw new TypeError(`whippet: email: the subject is longer than ${String(MAX_SUBJECT)} characters. Shorten it.`);
  }
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(input.headers ?? {})) {
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,75}$/.test(name) || RESERVED.has(name.toLowerCase())) {
      throw new TypeError(
        `whippet: email: the header name ${JSON.stringify(name)} cannot be set. Use letters, digits and dashes, ` +
          "and set addresses and the subject through their own options.",
      );
    }
    headers[name] = checkHeaderText(`the header ${name}`, value);
  }
  const size = Buffer.byteLength(input.html) + Buffer.byteLength(input.text);
  if (size > limits.maxSize) {
    throw new TypeError(
      `whippet: email: the message is ${formatSize(size)}, over the limit of ${formatSize(limits.maxSize)}. ` +
        "Link to large content instead of embedding it.",
    );
  }
  return {
    from: parseMailbox(input.from),
    to,
    cc,
    bcc,
    replyTo: input.replyTo === undefined ? null : parseMailbox(input.replyTo),
    subject,
    html: input.html,
    text: input.text,
    headers,
  };
}

/** Base64 in lines of 76 characters, as MIME requires. */
function base64Lines(text: string): string {
  return (
    Buffer.from(text)
      .toString("base64")
      .match(/.{1,76}/g) ?? []
  ).join("\r\n");
}

/**
 * Every address the message goes to, for SMTP's `RCPT TO`: `to`, `cc` and `bcc`, each once.
 *
 * @example
 * ```ts
 * recipients(message); // ["ada@example.com", "audit@acme.test"]
 * ```
 */
export function recipients(message: EmailMessage): string[] {
  return [...new Set([...message.to, ...message.cc, ...message.bcc].map((mailbox) => mailbox.address))];
}

/**
 * The domain of the sender's address, for `Message-ID` and `EHLO`.
 *
 * @example
 * ```ts
 * senderDomain(message); // "acme.test"
 * ```
 */
export function senderDomain(message: EmailMessage): string {
  return message.from.address.slice(message.from.address.lastIndexOf("@") + 1);
}

/**
 * The message in MIME form with CRLF line endings: headers (`Bcc` left out), then a `multipart/alternative` body.
 * `id` becomes the `Message-ID`.
 *
 * @example
 * ```ts
 * const data = toMime(message, "4f1c@acme.test", new Date());
 * ```
 */
export function toMime(message: EmailMessage, id: string, date: Date): string {
  const boundary = `=_whippet_${Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString("hex")}`;
  const lines = [
    `From: ${formatMailbox(message.from)}`,
    `To: ${message.to.map(formatMailbox).join(",\r\n ")}`,
    ...(message.cc.length === 0 ? [] : [`Cc: ${message.cc.map(formatMailbox).join(",\r\n ")}`]),
    ...(message.replyTo === null ? [] : [`Reply-To: ${formatMailbox(message.replyTo)}`]),
    `Subject: ${encodeHeaderText(message.subject)}`,
    `Date: ${date.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${id}>`,
    "MIME-Version: 1.0",
    ...Object.entries(message.headers).map(([name, value]) => `${name}: ${encodeHeaderText(value)}`),
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(message.text),
    `--${boundary}`,
    "Content-Type: text/html; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(message.html),
    `--${boundary}--`,
    "",
  ];
  return lines.join("\r\n");
}
