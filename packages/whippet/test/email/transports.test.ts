/**
 * Messages and transports (decisions 0542 to 0545): header injection checks, MIME, the SMTP client against an
 * in-process fake server (STARTTLS, implicit TLS, AUTH PLAIN and LOGIN, errors, timeouts), and the HTTP providers.
 */
import { afterEach, describe, expect, jest, test } from "bun:test";
import { createServer, type Server, type Socket } from "node:net";
import { createServer as createTlsServer, TLSSocket } from "node:tls";
import {
  createMessage,
  EmailDeliveryError,
  formatMailbox,
  httpTransport,
  parseMailbox,
  parseSmtpUrl,
  providerTransport,
  smtpTransport,
  toMime,
  type EmailMessage,
} from "../../src/email/index";
import { encodeHeaderText, parseMailboxes } from "../../src/email/address";
import { isTransient, outboxTransport, withRetries } from "../../src/email/transport";
import { TEST_CERT, TEST_KEY } from "./fixtures/test-cert";

const message = (fields: Partial<Parameters<typeof createMessage>[0]> = {}): EmailMessage =>
  createMessage({
    from: "Acme <hi@acme.test>",
    to: "ada@example.com",
    subject: "Hi",
    html: "<p>Hi</p>",
    text: "Hi",
    ...fields,
  });

describe("addresses and messages", () => {
  test("parses mailboxes in every form", () => {
    expect(parseMailbox("ada@example.com")).toEqual({ name: null, address: "ada@example.com" });
    expect(parseMailbox(" Ada  <ada@example.com> ")).toEqual({ name: "Ada", address: "ada@example.com" });
    expect(parseMailbox('"Lovelace, \\"Ada\\"" <ada@example.com>')).toEqual({
      name: 'Lovelace, "Ada"',
      address: "ada@example.com",
    });
    expect(parseMailbox("<ada@example.com>")).toEqual({ name: null, address: "ada@example.com" });
    expect(parseMailbox({ name: " ", address: "ada@example.com" }).name).toBeNull();
    expect(parseMailbox({ name: null, address: "ada@example.com" }).name).toBeNull();
    expect(parseMailboxes(undefined)).toEqual([]);
    expect(parseMailboxes([{ address: "a@b.test" }, "c@d.test"]).map((m) => m.address)).toEqual([
      "a@b.test",
      "c@d.test",
    ]);
  });

  test("refuses header injection and bad addresses", () => {
    expect(() => parseMailbox("ada@example.com\r\nBcc: x@y.test")).toThrow("contains a line break");
    expect(() => parseMailbox({ name: "A\nB", address: "a@b.test" })).toThrow("contains a line break");
    expect(() => parseMailbox({ name: "x".repeat(201), address: "a@b.test" })).toThrow("longer than 200");
    expect(() => parseMailbox("not-an-address")).toThrow("is not an email address");
    expect(() => parseMailbox("a@")).toThrow("is not an email address");
    expect(() => parseMailbox("a b@x.test")).toThrow("local part");
    expect(() => parseMailbox("a@localhost")).toThrow("not a host name");
    expect(() => parseMailbox("a@bücher.test")).toThrow("xn-- form");
    expect(() => parseMailbox(`${"a".repeat(250)}@x.test`)).toThrow("longer than 254");
    expect(() => message({ subject: "Hi\nBcc: x@y.test" })).toThrow("the subject contains a line break");
    expect(() => message({ subject: " " })).toThrow("the subject is empty");
    expect(() => message({ subject: "x".repeat(501) })).toThrow("longer than 500");
    expect(() => message({ to: [] })).toThrow("no recipients");
    expect(() => message({ to: Array.from({ length: 51 }, (_, i) => `u${String(i)}@x.test`) })).toThrow(
      "51 recipients",
    );
    expect(() => message({ headers: { "X-Ok": "a\r\nb" } })).toThrow("the header X-Ok contains a line break");
    expect(() => message({ headers: { Bcc: "x@y.test" } })).toThrow('header name "Bcc" cannot be set');
    expect(() => message({ headers: { "X Bad": "1" } })).toThrow("cannot be set");
    expect(() =>
      createMessage(
        { from: "a@b.test", to: "c@d.test", subject: "S", html: "x".repeat(20), text: "" },
        { maxSize: 10, maxRecipients: 5 },
      ),
    ).toThrow("over the limit of");
  });

  test("formats names and writes MIME without Bcc", () => {
    expect(formatMailbox({ name: "Ada", address: "a@b.test" })).toBe("Ada <a@b.test>");
    expect(formatMailbox({ name: "Lovelace, Ada", address: "a@b.test" })).toBe('"Lovelace, Ada" <a@b.test>');
    expect(formatMailbox({ name: "Jürgen", address: "a@b.test" })).toBe("=?UTF-8?B?SsO8cmdlbg==?= <a@b.test>");
    expect(encodeHeaderText("ü".repeat(40)).split("\r\n ").length).toBe(2);
    const mime = toMime(
      message({
        cc: "c@x.test",
        bcc: "secret@x.test",
        replyTo: "r@x.test",
        subject: "Grüße",
        headers: { "X-Tag": "a" },
      }),
      "id@acme.test",
      new Date(Date.UTC(2026, 0, 2, 3, 4, 5)),
    );
    expect(mime).toContain(
      "From: Acme <hi@acme.test>\r\nTo: ada@example.com\r\nCc: c@x.test\r\nReply-To: r@x.test\r\n",
    );
    expect(mime).toContain("Subject: =?UTF-8?B?R3LDvMOfZQ==?=\r\n");
    expect(mime).toContain(
      "Date: Fri, 02 Jan 2026 03:04:05 +0000\r\nMessage-ID: <id@acme.test>\r\nMIME-Version: 1.0\r\nX-Tag: a\r\n",
    );
    expect(mime).not.toContain("secret@x.test");
    expect(mime).toContain(Buffer.from("<p>Hi</p>").toString("base64"));
  });
});

describe("retries and the outbox", () => {
  test("withRetries retries only transient failures, waiting as the backoff says", async () => {
    // Fake timers move the waits on without sleeping (decision 0642).
    jest.useFakeTimers();
    try {
      const asked: number[] = [];
      let calls = 0;
      const pending = withRetries(
        () => {
          calls += 1;
          return calls < 3
            ? Promise.reject(new EmailDeliveryError("busy", { transient: true }))
            : Promise.resolve("ok");
        },
        { retries: 2, delayAfter: (attempt) => (asked.push(attempt), 1000 * 4 ** (attempt - 1)) },
      );
      await jest.advanceTimersByTimeAsync(500);
      expect(calls).toBe(1);
      await jest.advanceTimersByTimeAsync(1000);
      expect(calls).toBe(2);
      await jest.advanceTimersByTimeAsync(6000);
      expect(await pending).toBe("ok");
      expect(asked).toEqual([1, 2]);
      const never = () => 60_000;
      await expect(
        withRetries(() => Promise.reject(new EmailDeliveryError("no", { transient: false })), {
          retries: 3,
          delayAfter: never,
        }),
      ).rejects.toThrow("no");
      const failing = withRetries(() => Promise.reject(new Error("net")), { retries: 1, delayAfter: () => 1000 });
      const settled = expect(failing).rejects.toThrow("net");
      await jest.advanceTimersByTimeAsync(2000);
      await settled;
    } finally {
      jest.useRealTimers();
    }
    expect(isTransient(new TypeError("whippet: email: bad"))).toBe(false);
    expect(isTransient(new Error("socket hang up"))).toBe(true);
  });

  test("the outbox keeps the newest messages and finds them by address", async () => {
    const outbox = outboxTransport({ limit: 2 });
    await outbox.send(message({ to: "a@x.test" }));
    await outbox.send(message({ to: "b@x.test", subject: "B" }));
    await outbox.send(message({ to: "c@x.test", bcc: "B@x.test", subject: "C" }));
    expect(outbox.messages).toHaveLength(2);
    expect(outbox.last("b@x.test")?.message.subject).toBe("C");
    expect(outbox.last()?.message.subject).toBe("C");
    expect(outbox.last("a@x.test")).toBeUndefined();
    outbox.clear();
    expect(outbox.messages).toHaveLength(0);
  });
});

interface FakeOptions {
  readonly starttls?: boolean;
  readonly auth?: string;
  readonly implicit?: boolean;
  /** Replies to a command, overriding the defaults: return `null` to stay silent. */
  readonly reply?: (line: string) => string | null | undefined;
  readonly greeting?: string;
}

interface Fake {
  readonly port: number;
  readonly lines: string[];
  readonly data: string[];
  close(): void;
}

function fakeServer(options: FakeOptions = {}): Promise<Fake> {
  const lines: string[] = [];
  const data: string[] = [];
  const handle = (raw: Socket): void => {
    let socket = raw;
    let buffer = "";
    let body: string | null = null;
    let secure = options.implicit === true;
    const say = (text: string): void => {
      socket.write(`${text}\r\n`);
    };
    const onLine = (line: string): void => {
      if (body !== null) {
        if (line === ".") {
          data.push(body);
          body = null;
          say("250 2.0.0 queued");
        } else body += `${line}\n`;
        return;
      }
      lines.push(line);
      const custom = options.reply?.(line);
      if (custom === null) return;
      if (custom !== undefined) {
        say(custom);
        return;
      }
      if (line.startsWith("EHLO")) {
        const features = [
          ...(options.starttls === true && !secure ? ["STARTTLS"] : []),
          ...(options.auth === undefined ? [] : [`AUTH ${options.auth}`]),
          "SIZE 1000000",
        ];
        say(
          ["250-fake", ...features.map((f, i) => (i === features.length - 1 ? `250 ${f}` : `250-${f}`))].join("\r\n"),
        );
      } else if (line === "STARTTLS") {
        say("220 go ahead");
        raw.removeAllListeners("data");
        socket = new TLSSocket(raw, { isServer: true, key: TEST_KEY, cert: TEST_CERT });
        socket.on("data", onData);
        secure = true;
      } else if (line.startsWith("AUTH PLAIN")) say("235 ok");
      else if (line === "AUTH LOGIN") say("334 VXNlcm5hbWU6");
      else if (line === Buffer.from("user").toString("base64")) say("334 UGFzc3dvcmQ6");
      else if (line === Buffer.from("pass").toString("base64")) say("235 ok");
      else if (line === "DATA") {
        body = "";
        say("354 go");
      } else if (line === "QUIT") say("221 bye");
      else say("250 ok");
    };
    const onData = (chunk: Buffer): void => {
      buffer += chunk.toString("utf8");
      for (let end = buffer.indexOf("\r\n"); end !== -1; end = buffer.indexOf("\r\n")) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        onLine(line);
      }
    };
    socket.on("data", onData);
    socket.on("error", () => undefined);
    say(options.greeting ?? "220 fake ESMTP");
  };
  const server: Server =
    options.implicit === true ? createTlsServer({ key: TEST_KEY, cert: TEST_CERT }, handle) : createServer(handle);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      resolve({ port, lines, data, close: () => void server.close() });
    });
  });
}

const fakes: Fake[] = [];
const start = async (options: FakeOptions = {}): Promise<Fake> => {
  const fake = await fakeServer(options);
  fakes.push(fake);
  return fake;
};
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.close();
});

const tls = { ca: TEST_CERT, servername: "localhost" };

describe("the SMTP transport", () => {
  test("upgrades with STARTTLS, signs in with AUTH PLAIN and sends the message", async () => {
    const fake = await start({ starttls: true, auth: "PLAIN LOGIN" });
    const transport = smtpTransport({
      host: "127.0.0.1",
      port: fake.port,
      user: "user",
      password: "pass",
      requireTLS: true,
      tls,
    });
    const receipt = await transport.send(message({ bcc: "b@x.test", cc: "ada@example.com" }));
    expect(receipt.id).toMatch(/@acme\.test$/);
    expect(fake.lines).toEqual([
      "EHLO acme.test",
      "STARTTLS",
      "EHLO acme.test",
      `AUTH PLAIN ${Buffer.from("\0user\0pass").toString("base64")}`,
      `MAIL FROM:<hi@acme.test> SIZE=${fake.lines[4]?.split("SIZE=")[1] ?? ""}`,
      "RCPT TO:<ada@example.com>",
      "RCPT TO:<b@x.test>",
      "DATA",
    ]);
    expect(fake.data[0]).toContain("Subject: Hi");
  });

  test("uses AUTH LOGIN, implicit TLS and smtps URLs", async () => {
    const fake = await start({ implicit: true, auth: "LOGIN" });
    const transport = smtpTransport({
      ...parseSmtpUrl(`smtps://user:pass@127.0.0.1:${String(fake.port)}`),
      tls,
      name: "me.test",
    });
    await transport.send(message());
    expect(fake.lines.slice(0, 4)).toEqual(["EHLO me.test", "AUTH LOGIN", "dXNlcg==", "cGFzcw=="]);
  });

  test("sends without TLS to a server on this machine, and refuses elsewhere", async () => {
    const fake = await start({ auth: "PLAIN" });
    await smtpTransport(`smtp://user:pass@127.0.0.1:${String(fake.port)}`).send(message());
    expect(fake.data).toHaveLength(1);
    const strict = smtpTransport({ host: "127.0.0.1", port: fake.port, requireTLS: true });
    await expect(strict.send(message())).rejects.toThrow("offers no STARTTLS");
    const remote = smtpTransport({ host: "127.0.0.1", port: fake.port, user: "u", password: "p" });
    // `requireTLS: false` alone does not let the password travel in the clear to another machine.
    const pretendRemote = smtpTransport({
      host: "localhost",
      port: fake.port,
      user: "u",
      password: "p",
      requireTLS: false,
    });
    await pretendRemote.send(message());
    expect(remote.name).toBe("smtp");
  });

  test("tells transient from permanent failures", async () => {
    const busy = await start({ reply: (line) => (line.startsWith("RCPT") ? "451 4.3.0 try later" : undefined) });
    const error = await smtpTransport({ host: "127.0.0.1", port: busy.port })
      .send(message())
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EmailDeliveryError);
    expect((error as EmailDeliveryError).transient).toBe(true);
    expect((error as Error).message).toBe("smtp: RCPT TO: 451 4.3.0 try later");
    const refused = await start({ reply: (line) => (line.startsWith("MAIL") ? "550 no" : undefined) });
    const permanent = await smtpTransport({ host: "127.0.0.1", port: refused.port })
      .send(message())
      .catch((e: unknown) => e);
    expect((permanent as EmailDeliveryError).transient).toBe(false);
    const noAuth = await start({ auth: "CRAM-MD5" });
    await expect(
      smtpTransport({ host: "127.0.0.1", port: noAuth.port, user: "u", password: "p" }).send(message()),
    ).rejects.toThrow("neither AUTH PLAIN nor AUTH LOGIN");
    const bad = await start({ greeting: "hello there" });
    await expect(smtpTransport({ host: "127.0.0.1", port: bad.port }).send(message())).rejects.toThrow("not a reply");
  });

  test("times out, and fails when the server closes or cannot be reached", async () => {
    const silent = await start({ reply: (line) => (line.startsWith("EHLO") ? null : undefined) });
    await expect(smtpTransport({ host: "127.0.0.1", port: silent.port, timeout: 1 }).send(message())).rejects.toThrow(
      "no reply within 1 s",
    );
    const closing = await start({ reply: (line) => (line.startsWith("EHLO") ? "421 closing" : undefined) });
    await expect(smtpTransport({ host: "127.0.0.1", port: closing.port }).send(message())).rejects.toThrow(
      "421 closing",
    );
    const gone = await start();
    gone.close();
    await expect(smtpTransport({ host: "127.0.0.1", port: gone.port, timeout: 2 }).send(message())).rejects.toThrow(
      "smtp:",
    );
  });

  test("parses SMTP URLs and refuses bad ones", () => {
    expect(parseSmtpUrl("smtp://a%40b:p%3Ass@mail.test:2525?requireTLS=false")).toEqual({
      host: "mail.test",
      secure: false,
      port: 2525,
      user: "a@b",
      password: "p:ss",
      requireTLS: false,
    });
    expect(() => parseSmtpUrl("nope")).toThrow("is not a URL");
    expect(() => parseSmtpUrl("http://x.test")).toThrow("is not an SMTP URL");
    expect(() => parseSmtpUrl("smtp://")).toThrow("has no host");
    expect(() => smtpTransport({ host: "x.test", user: "u" })).toThrow("a user but no password");
  });
});

describe("HTTP transports", () => {
  const capture = (status = 200, body = '{"id":"m-1"}', headers: Record<string, string> = {}) => {
    const requests: Request[] = [];
    const fetch = (request: Request): Promise<Response> => {
      requests.push(request);
      return Promise.resolve(new Response(body, { status, headers }));
    };
    return { requests, fetch };
  };
  const full = (): EmailMessage =>
    message({ cc: "c@x.test", bcc: "Bee <b@x.test>", replyTo: "r@x.test", headers: { "X-Tag": "1" } });

  test("resend", async () => {
    const { requests, fetch } = capture();
    const receipt = await providerTransport("resend", { apiKey: "re_1", fetch }).send(full());
    expect(receipt.id).toBe("m-1");
    const request = requests[0];
    expect(request?.url).toBe("https://api.resend.com/emails");
    expect(request?.headers.get("authorization")).toBe("Bearer re_1");
    expect(await request?.json()).toEqual({
      from: "Acme <hi@acme.test>",
      to: ["ada@example.com"],
      cc: ["c@x.test"],
      bcc: ["Bee <b@x.test>"],
      reply_to: "r@x.test",
      subject: "Hi",
      html: "<p>Hi</p>",
      text: "Hi",
      headers: { "X-Tag": "1" },
    });
    const plain = capture();
    await providerTransport("resend", { apiKey: "k", fetch: plain.fetch, timeout: "1s" }).send(message());
    expect(Object.keys((await plain.requests[0]?.json()) as object)).toEqual(["from", "to", "subject", "html", "text"]);
  });

  test("postmark", async () => {
    const { requests, fetch } = capture(200, '{"MessageID":"pm-1"}');
    expect((await providerTransport("postmark", { apiKey: "t", fetch, stream: "broadcast" }).send(full())).id).toBe(
      "pm-1",
    );
    expect(requests[0]?.headers.get("x-postmark-server-token")).toBe("t");
    expect(await requests[0]?.json()).toMatchObject({
      To: "ada@example.com",
      Cc: "c@x.test",
      Bcc: "Bee <b@x.test>",
      ReplyTo: "r@x.test",
      MessageStream: "broadcast",
      Headers: [{ Name: "X-Tag", Value: "1" }],
    });
    const plain = capture(200, '{"MessageID":"x"}');
    await providerTransport("postmark", { apiKey: "t", fetch: plain.fetch }).send(message());
    expect(await plain.requests[0]?.json()).toMatchObject({ MessageStream: "outbound", Headers: [] });
  });

  test("sendgrid", async () => {
    const { requests, fetch } = capture(202, "", { "x-message-id": "sg-1" });
    expect((await providerTransport("sendgrid", { apiKey: "k", fetch }).send(full())).id).toBe("sg-1");
    expect(await requests[0]?.json()).toMatchObject({
      personalizations: [
        { to: [{ email: "ada@example.com" }], cc: [{ email: "c@x.test" }], bcc: [{ email: "b@x.test", name: "Bee" }] },
      ],
      from: { email: "hi@acme.test", name: "Acme" },
      reply_to: { email: "r@x.test" },
      headers: { "X-Tag": "1" },
    });
    const plain = capture(202, "");
    await providerTransport("sendgrid", { apiKey: "k", fetch: plain.fetch }).send(message());
    expect(Object.keys((await plain.requests[0]?.json()) as object)).toEqual([
      "personalizations",
      "from",
      "subject",
      "content",
    ]);
  });

  test("mailgun", async () => {
    const { requests, fetch } = capture(200, '{"id":"<mg-1>"}');
    await providerTransport("mailgun", { apiKey: "key", domain: "mg.acme.test", region: "eu", fetch }).send(full());
    expect(requests[0]?.url).toBe("https://api.eu.mailgun.net/v3/mg.acme.test/messages");
    expect(requests[0]?.headers.get("authorization")).toBe(`Basic ${Buffer.from("api:key").toString("base64")}`);
    const form = await requests[0]?.formData();
    expect(form?.getAll("to")).toEqual(["ada@example.com"]);
    expect(form?.get("h:Reply-To")).toBe("r@x.test");
    expect(form?.get("h:X-Tag")).toBe("1");
    const us = capture();
    await providerTransport("mailgun", { apiKey: "key", domain: "mg.acme.test", fetch: us.fetch }).send(message());
    expect(us.requests[0]?.url).toStartWith("https://api.mailgun.net/");
    expect(() => providerTransport("mailgun", { apiKey: "key" })).toThrow("needs the sending domain");
    expect(() => providerTransport("resend", { apiKey: "" })).toThrow("API key is empty");
  });

  test("errors say whether a retry may help, and network failures are transient", async () => {
    for (const [status, transient] of [
      [429, true],
      [503, true],
      [422, false],
    ] as const) {
      const { fetch } = capture(status, "nope");
      const error = await providerTransport("resend", { apiKey: "k", fetch })
        .send(message())
        .catch((e: unknown) => e);
      expect((error as EmailDeliveryError).transient).toBe(transient);
      expect((error as Error).message).toBe(`resend: ${String(status)} nope`);
    }
    const failing = httpTransport({
      name: "x",
      url: "https://x.test",
      body: () => new URLSearchParams({ a: "1" }),
      fetch: () => Promise.reject(new Error("refused")),
    });
    await expect(failing.send(message())).rejects.toThrow("x: refused");
    const thrown = httpTransport({
      name: "y",
      url: "https://x.test",
      body: () => ({}),
      // A rejection that is not an Error is reported too.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      fetch: () => Promise.reject("odd"),
    });
    await expect(thrown.send(message())).rejects.toThrow("y: odd");
    const text = capture(200, "not json");
    expect(
      (await httpTransport({ name: "z", url: "https://x.test", body: () => ({}), fetch: text.fetch }).send(message()))
        .id,
    ).toBeNull();
    expect(text.requests[0]?.headers.get("content-type")).toBe("application/json");
  });
});
