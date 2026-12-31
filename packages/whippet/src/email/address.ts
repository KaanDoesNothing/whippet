/**
 * Address and header checks for outgoing email (decision 0543). Every value that ends up in a message header goes
 * through here first, so a visitor's input can never add a header or a recipient (header injection): carriage
 * returns, line feeds and NUL are refused everywhere, addresses must be plain `local@domain`, and names are quoted
 * or encoded when the message is written.
 */

/**
 * One mailbox: an address and an optional display name.
 *
 * @example
 * ```ts
 * const ada: Mailbox = { name: "Ada Lovelace", address: "ada@example.com" };
 * ```
 */
export interface Mailbox {
  readonly name: string | null;
  readonly address: string;
}

/**
 * A mailbox as callers write it: `"ada@example.com"`, `"Ada <ada@example.com>"` or `{ name, address }`.
 *
 * @example
 * ```ts
 * const to: AddressInput = { name: "Ada", address: "ada@example.com" };
 * ```
 */
export type AddressInput = string | { readonly name?: string | null; readonly address: string };

/** The longest address SMTP carries (RFC 5321, section 4.5.3.1.3, less the angle brackets). */
const MAX_ADDRESS = 254;
const MAX_LOCAL = 64;
const MAX_NAME = 200;
// Dot-atom local parts only: quoted local parts ("a b"@x) are legal but used by nobody and easy to get wrong.
const LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL = /^(?!-)[A-Za-z0-9-]{1,63}(?<!-)$/;
const BREAKS = /[\r\n\0]/;

function fail(what: string, problem: string, fix: string): never {
  throw new TypeError(`whippet: email: ${what} ${problem}. ${fix}.`);
}

/**
 * Throws when `value` holds a carriage return, a line feed or NUL, which would end a header line early.
 *
 * @example
 * ```ts
 * checkHeaderText("subject", "Welcome!"); // passes
 * checkHeaderText("subject", "Hi\r\nBcc: x@y"); // throws
 * ```
 */
export function checkHeaderText(what: string, value: string): string {
  if (BREAKS.test(value)) fail(what, "contains a line break", "Remove carriage returns and line feeds from it");
  return value;
}

/**
 * Checks a bare address (`local@domain`) and returns it. Domains must be ASCII: write internationalized domains in
 * their `xn--` form. An IP literal domain (`user@[127.0.0.1]`) is refused too.
 *
 * @example
 * ```ts
 * checkAddress("ada@example.com"); // "ada@example.com"
 * ```
 */
export function checkAddress(address: string): string {
  checkHeaderText(`the address ${JSON.stringify(address)}`, address);
  const what = `the address ${JSON.stringify(address)}`;
  const fix = 'Use a plain address such as "ada@example.com"';
  if (address.length > MAX_ADDRESS) fail(what, `is longer than ${String(MAX_ADDRESS)} characters`, fix);
  const at = address.lastIndexOf("@");
  if (at <= 0 || at === address.length - 1) fail(what, "is not an email address", fix);
  const local = address.slice(0, at);
  const domain = address.slice(at + 1);
  if (local.length > MAX_LOCAL || !LOCAL.test(local)) fail(what, "has a local part email servers refuse", fix);
  const labels = domain.split(".");
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label))) {
    fail(what, "has a domain that is not a host name", `${fix}; write other alphabets in their xn-- form`);
  }
  return address;
}

/**
 * Parses and checks one mailbox. Strings may be `addr`, `Name <addr>` or `"Name" <addr>`.
 *
 * @example
 * ```ts
 * parseMailbox("Ada <ada@example.com>"); // { name: "Ada", address: "ada@example.com" }
 * ```
 */
export function parseMailbox(input: AddressInput): Mailbox {
  if (typeof input !== "string") {
    const name = input.name === undefined || input.name === null || input.name.trim() === "" ? null : input.name.trim();
    if (name !== null) checkName(name);
    return { name, address: checkAddress(input.address.trim()) };
  }
  checkHeaderText(`the address ${JSON.stringify(input)}`, input);
  const match = /^\s*(.*?)\s*<([^<>]*)>\s*$/.exec(input);
  if (match === null) return { name: null, address: checkAddress(input.trim()) };
  let name = match[1] ?? "";
  if (name.length >= 2 && name.startsWith('"') && name.endsWith('"')) name = name.slice(1, -1).replace(/\\(.)/g, "$1");
  if (name !== "") checkName(name);
  return { name: name === "" ? null : name, address: checkAddress((match[2] ?? "").trim()) };
}

function checkName(name: string): void {
  checkHeaderText(`the name ${JSON.stringify(name)}`, name);
  if (name.length > MAX_NAME) {
    fail(
      `the name ${JSON.stringify(name.slice(0, 20))}...`,
      `is longer than ${String(MAX_NAME)} characters`,
      "Shorten it",
    );
  }
}

/**
 * Parses one mailbox or a list of them; an empty list gives `[]`.
 *
 * @example
 * ```ts
 * parseMailboxes(["ada@example.com", "Bob <bob@example.com>"]).length; // 2
 * ```
 */
export function parseMailboxes(input: AddressInput | readonly AddressInput[] | undefined): Mailbox[] {
  if (input === undefined) return [];
  return isList(input) ? input.map(parseMailbox) : [parseMailbox(input)];
}

// Array.isArray does not narrow readonly arrays out of a union.
function isList(input: AddressInput | readonly AddressInput[]): input is readonly AddressInput[] {
  return Array.isArray(input);
}

/**
 * RFC 2047 encoded word for header text that is not plain ASCII: `=?UTF-8?B?...?=`, split so no line grows past
 * 76 characters. Plain ASCII comes back unchanged.
 *
 * @example
 * ```ts
 * encodeHeaderText("Grüße"); // "=?UTF-8?B?R3LDvMOfZQ==?="
 * ```
 */
export function encodeHeaderText(text: string): string {
  // Printable ASCII only; a tab or control character is encoded as well.
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  const words: string[] = [];
  let chunk = "";
  for (const char of text) {
    // 45 bytes of UTF-8 become 60 base64 characters, which keeps each encoded word within 75 characters.
    if (Buffer.byteLength(chunk + char) > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += char;
  }
  if (chunk !== "") words.push(chunk);
  return words.map((word) => `=?UTF-8?B?${Buffer.from(word).toString("base64")}?=`).join("\r\n ");
}

/**
 * A mailbox as a header value: `ada@example.com`, `Ada <ada@example.com>`, or the name quoted or encoded.
 *
 * @example
 * ```ts
 * formatMailbox({ name: "Lovelace, Ada", address: "ada@example.com" }); // "\"Lovelace, Ada\" <ada@example.com>"
 * ```
 */
export function formatMailbox(mailbox: Mailbox): string {
  if (mailbox.name === null) return mailbox.address;
  const name = /^[\x20-\x7e]*$/.test(mailbox.name)
    ? /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~ -]*$/.test(mailbox.name)
      ? mailbox.name
      : `"${mailbox.name.replace(/(["\\])/g, "\\$1")}"`
    : encodeHeaderText(mailbox.name);
  return `${name} <${mailbox.address}>`;
}
