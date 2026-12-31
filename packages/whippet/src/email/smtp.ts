/**
 * A minimal SMTP client (decision 0544, RFC 5321): one connection per message, `EHLO`, `STARTTLS` (RFC 3207) or
 * implicit TLS, `AUTH PLAIN` or `AUTH LOGIN` (RFC 4954), `MAIL FROM`, `RCPT TO`, `DATA`, `QUIT`, and a timeout on
 * every reply. It uses `node:net` and `node:tls`, which Bun implements natively, because `tls.connect({ socket })`
 * is the documented way to turn an open connection into TLS for `STARTTLS`.
 *
 * Credentials are never sent over a connection without TLS, except to a server on this machine (a local catcher
 * such as Mailpit), and `STARTTLS` is required by default for every other server.
 */
import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect, type ConnectionOptions } from "node:tls";
import { recipients, senderDomain, toMime, type EmailMessage } from "./message";
import { parseDuration, type DurationString } from "../session/duration";
import { EmailDeliveryError, type Transport } from "./transport";

/**
 * Options of {@link smtpTransport}.
 *
 * @example
 * ```ts
 * const options: SmtpOptions = { host: "smtp.example.com", port: 587, user: "apikey", password: Bun.env.SMTP_PASSWORD };
 * ```
 */
export interface SmtpOptions {
  readonly host: string;
  /** Defaults to 465 with `secure`, else 587. */
  readonly port?: number;
  /** TLS from the first byte (port 465). Without it, the connection is upgraded with `STARTTLS`. */
  readonly secure?: boolean;
  readonly user?: string;
  readonly password?: string;
  /**
   * Refuses to send when the server offers no `STARTTLS`. Defaults to `true`, except for a server on this machine.
   */
  readonly requireTLS?: boolean;
  /** The name given in `EHLO`. Defaults to the domain of the sender's address. */
  readonly name?: string;
  /** How long to wait for each reply: seconds, or a string such as `"30s"`. Defaults to 30 seconds. */
  readonly timeout?: number | DurationString;
  /** Extra TLS options, such as `ca` for a private certificate authority. */
  readonly tls?: Pick<ConnectionOptions, "ca" | "rejectUnauthorized" | "servername">;
}

interface Reply {
  readonly code: number;
  readonly text: string;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function smtpError(context: string, reply: Reply): EmailDeliveryError {
  // 4xx replies are temporary by definition (RFC 5321, section 4.2.1); 5xx are permanent.
  return new EmailDeliveryError(`smtp: ${context}: ${String(reply.code)} ${reply.text}`, {
    transient: reply.code >= 400 && reply.code < 500,
  });
}

/** Reads replies from a socket, one at a time, each within the timeout. */
class Replies {
  private buffer = "";
  private lines: string[] = [];
  private readonly ready: Reply[] = [];
  private waiting: { resolve: (reply: Reply) => void; reject: (error: Error) => void } | null = null;
  private failure: Error | null = null;
  private socket: Socket;

  constructor(
    socket: Socket,
    private readonly timeout: number,
  ) {
    this.socket = socket;
    this.listen(socket);
  }

  private readonly onData = (chunk: Buffer | string): void => {
    this.buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    for (let end = this.buffer.indexOf("\n"); end !== -1; end = this.buffer.indexOf("\n")) {
      const line = this.buffer.slice(0, end).replace(/\r$/, "");
      this.buffer = this.buffer.slice(end + 1);
      const match = /^(\d{3})([ -]?)(.*)$/.exec(line);
      if (match === null) {
        this.fail(new EmailDeliveryError(`smtp: the server sent a line that is not a reply`, { transient: true }));
        return;
      }
      this.lines.push(match[3] ?? "");
      if (match[2] !== "-") {
        this.push({ code: Number(match[1]), text: this.lines.join("\n") });
        this.lines = [];
      }
    }
    if (this.buffer.length > 64 * 1024) {
      this.fail(new EmailDeliveryError("smtp: the server sent a reply longer than 64 KB", { transient: true }));
    }
  };

  private readonly onError = (error: Error): void => {
    this.fail(new EmailDeliveryError(`smtp: ${error.message}`, { transient: true, cause: error }));
  };

  private readonly onClose = (): void => {
    this.fail(new EmailDeliveryError("smtp: the server closed the connection", { transient: true }));
  };

  private listen(socket: Socket): void {
    socket.on("data", this.onData);
    socket.on("error", this.onError);
    socket.on("close", this.onClose);
  }

  /** Stops reading `socket`, before it is wrapped in TLS. */
  detach(): void {
    this.socket.off("data", this.onData);
    this.socket.off("error", this.onError);
    this.socket.off("close", this.onClose);
  }

  /** Reads from a new socket (the TLS one after `STARTTLS`). */
  attach(socket: Socket): void {
    this.socket = socket;
    this.buffer = "";
    this.listen(socket);
  }

  private push(reply: Reply): void {
    const waiting = this.waiting;
    this.waiting = null;
    if (waiting === null) this.ready.push(reply);
    else waiting.resolve(reply);
  }

  private fail(error: Error): void {
    this.failure ??= error;
    const waiting = this.waiting;
    this.waiting = null;
    waiting?.reject(this.failure);
  }

  read(): Promise<Reply> {
    const next = this.ready.shift();
    if (next !== undefined) return Promise.resolve(next);
    if (this.failure !== null) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting = null;
        reject(new EmailDeliveryError(`smtp: no reply within ${String(this.timeout / 1000)} s`, { transient: true }));
      }, this.timeout);
      this.waiting = {
        resolve: (reply) => {
          clearTimeout(timer);
          resolve(reply);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
    });
  }
}

function connected(socket: Socket, event: "connect" | "secureConnect", timeout: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new EmailDeliveryError(`smtp: could not connect within ${String(timeout / 1000)} s`, { transient: true }));
    }, timeout);
    socket.once(event, () => {
      clearTimeout(timer);
      socket.off("error", onError);
      resolve(socket);
    });
    const onError = (error: Error): void => {
      clearTimeout(timer);
      reject(new EmailDeliveryError(`smtp: ${error.message}`, { transient: true, cause: error }));
    };
    socket.once("error", onError);
  });
}

/** Lines starting with a dot get a second one, so the body cannot end the `DATA` command early (RFC 5321 4.5.2). */
function dotStuff(data: string): string {
  return data.replace(/(^|\r\n)\./g, "$1..");
}

/** The capabilities an `EHLO` reply lists, upper case: `STARTTLS`, `AUTH PLAIN LOGIN`, `SIZE 10240000`. */
function capabilities(reply: Reply): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of reply.text.split("\n").slice(1)) {
    const [name = "", ...rest] = line.trim().split(/[\s=]+/);
    if (name !== "") map.set(name.toUpperCase(), rest.join(" ").toUpperCase());
  }
  return map;
}

/**
 * Parses an `smtp://` or `smtps://` URL: `smtp://user:password@host:587`, with `?requireTLS=false` to send
 * without TLS to a server that offers none. User and password are percent-decoded.
 *
 * @example
 * ```ts
 * parseSmtpUrl("smtps://apikey:s3cret@smtp.example.com"); // { host: "smtp.example.com", secure: true, ... }
 * ```
 */
export function parseSmtpUrl(text: string): SmtpOptions {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new TypeError("whippet: email: the SMTP URL is not a URL. Write it as smtp://user:password@host:587.");
  }
  if (url.protocol !== "smtp:" && url.protocol !== "smtps:") {
    throw new TypeError(`whippet: email: ${url.protocol} is not an SMTP URL. Start it with smtp:// or smtps://.`);
  }
  const host = url.hostname;
  if (host === "")
    throw new TypeError("whippet: email: the SMTP URL has no host. Write smtp://user:password@host:587.");
  const options: { -readonly [K in keyof SmtpOptions]: SmtpOptions[K] } = { host, secure: url.protocol === "smtps:" };
  if (url.port !== "") options.port = Number(url.port);
  if (url.username !== "") options.user = decodeURIComponent(url.username);
  if (url.password !== "") options.password = decodeURIComponent(url.password);
  const requireTLS = url.searchParams.get("requireTLS");
  if (requireTLS !== null) options.requireTLS = requireTLS !== "false";
  return options;
}

/**
 * The SMTP transport: sends each message over its own connection, with `STARTTLS` and authentication.
 *
 * @example
 * ```ts
 * import { defineMailer, smtpTransport } from "whippet-lang/email";
 *
 * const mailer = defineMailer({
 *   transport: smtpTransport({ host: "smtp.example.com", user: "apikey", password: Bun.env.SMTP_PASSWORD ?? "" }),
 *   from: "Acme <hello@acme.test>",
 * });
 * ```
 */
export function smtpTransport(input: SmtpOptions | string): Transport {
  const options = typeof input === "string" ? parseSmtpUrl(input) : input;
  const secure = options.secure ?? false;
  const port = options.port ?? (secure ? 465 : 587);
  const local = LOOPBACK.has(options.host.toLowerCase());
  const requireTLS = options.requireTLS ?? !local;
  const timeout = parseDuration(options.timeout ?? 30, "smtpTransport timeout") * 1000;
  if (options.user !== undefined && options.password === undefined) {
    throw new TypeError("whippet: email: SMTP has a user but no password. Pass both or neither.");
  }
  const tlsOptions = { servername: options.host, ...options.tls };

  return {
    name: "smtp",
    async send(message: EmailMessage) {
      let socket = await connected(
        secure ? tlsConnect({ host: options.host, port, ...tlsOptions }) : netConnect({ host: options.host, port }),
        secure ? "secureConnect" : "connect",
        timeout,
      );
      const replies = new Replies(socket, timeout);
      let encrypted = secure;
      const command = async (line: string, expect: readonly number[], context: string): Promise<Reply> => {
        if (line !== "") socket.write(`${line}\r\n`);
        const reply = await replies.read();
        if (!expect.includes(reply.code)) throw smtpError(context, reply);
        return reply;
      };
      try {
        await command("", [220], "greeting");
        const name = (options.name ?? senderDomain(message)).replace(/[^A-Za-z0-9.-]/g, "");
        let features = capabilities(await command(`EHLO ${name}`, [250], "EHLO"));
        if (!encrypted && features.has("STARTTLS")) {
          await command("STARTTLS", [220], "STARTTLS");
          replies.detach();
          socket = await connected(tlsConnect({ socket, ...tlsOptions }), "secureConnect", timeout);
          replies.attach(socket);
          encrypted = true;
          features = capabilities(await command(`EHLO ${name}`, [250], "EHLO"));
        } else if (!encrypted && requireTLS) {
          throw new EmailDeliveryError(
            `smtp: ${options.host} offers no STARTTLS, and requireTLS is on. Use smtps:// or a server with TLS.`,
            { transient: false },
          );
        }
        if (options.user !== undefined && options.password !== undefined) {
          if (!encrypted && !local) {
            throw new EmailDeliveryError("smtp: refusing to send the password without TLS.", { transient: false });
          }
          const mechanisms = (features.get("AUTH") ?? "").split(" ");
          if (mechanisms.includes("PLAIN")) {
            const token = Buffer.from(`\0${options.user}\0${options.password}`).toString("base64");
            await command(`AUTH PLAIN ${token}`, [235], "AUTH PLAIN");
          } else if (mechanisms.includes("LOGIN")) {
            await command("AUTH LOGIN", [334], "AUTH LOGIN");
            await command(Buffer.from(options.user).toString("base64"), [334], "AUTH LOGIN user");
            await command(Buffer.from(options.password).toString("base64"), [235], "AUTH LOGIN password");
          } else {
            throw new EmailDeliveryError("smtp: the server offers neither AUTH PLAIN nor AUTH LOGIN.", {
              transient: false,
            });
          }
        }
        const id = `${crypto.randomUUID()}@${senderDomain(message)}`;
        const data = toMime(message, id, new Date());
        const size = features.has("SIZE") ? ` SIZE=${String(Buffer.byteLength(data))}` : "";
        await command(`MAIL FROM:<${message.from.address}>${size}`, [250], "MAIL FROM");
        for (const address of recipients(message)) await command(`RCPT TO:<${address}>`, [250, 251], "RCPT TO");
        await command("DATA", [354], "DATA");
        // The MIME text ends with a line break, so a lone dot on the next line ends the data.
        await command(`${dotStuff(data)}.`, [250], "message");
        socket.write("QUIT\r\n");
        return { id };
      } finally {
        replies.detach();
        socket.destroy();
      }
    },
  };
}
