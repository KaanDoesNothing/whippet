/**
 * The mailer (decisions 0540 and 0546): transports from config, the outbox in tests and development, retries, the
 * queue in storage, `sendEmail()`, and the Emails and Flags DevTools sections (decision 0549).
 */
import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { join } from "node:path";
import {
  configureMailer,
  defineMailer,
  EmailDeliveryError,
  mailer,
  resolveTransport,
  sendEmail,
  type EmailMessage,
  type Transport,
} from "../../src/email/index";
import { configureStorage } from "../../src/storage/registry";
import { createStorage } from "../../src/storage/storage";
import { memoryDriver } from "../../src/storage/memory";
import { registerAppSections } from "../../src/devtools/app-sections";
import { clearDevtoolsSections, devtoolsSection, sectionsData } from "../../src/devtools/sections";
import { devtoolsData, DEVTOOLS_DATA_PATH, DEVTOOLS_TOKEN_HEADER } from "../../src/devtools/child";
import { createDevtools } from "../../src/devtools/server";
import { createFlagState } from "../../src/flags/store";
import { setJobsClock } from "../../src/jobs/enqueue";
import { memoryBackend } from "../../src/jobs/memory";
import { jobsState } from "../../src/jobs/state";
import Welcome from "./fixtures/Welcome.whip";

const props = { name: "Ada", link: "https://x.test/c" };
const production = { production: true, env: {} };

/** A transport that fails `failures` times with `error`, then delivers. */
function flaky(failures: number, error: Error = new EmailDeliveryError("busy", { transient: true })) {
  const sent: EmailMessage[] = [];
  let left = failures;
  const transport: Transport = {
    name: "flaky",
    send(message) {
      if (left > 0) {
        left -= 1;
        return Promise.reject(error);
      }
      sent.push(message);
      return Promise.resolve({ id: `id-${String(sent.length)}` });
    },
  };
  return { transport, sent };
}

afterEach(() => {
  configureMailer(null);
  configureStorage(null);
  clearDevtoolsSections();
});

describe("defineMailer", () => {
  test("keeps messages in an outbox outside production, and says so in development", async () => {
    const lines: string[] = [];
    const mail = defineMailer(
      { from: "Acme <hi@acme.test>", replyTo: "help@acme.test", transport: "smtp://localhost:1025" },
      { production: false, log: (line) => lines.push(line), env: {} },
    );
    const sent = await mail.send(Welcome, props, { to: "ada@example.com", headers: { "X-Tag": "1" } });
    expect(sent.queued).toBe(false);
    expect(mail.transport.name).toBe("outbox");
    expect(mail.outbox?.last("ada@example.com")?.message.replyTo?.address).toBe("help@acme.test");
    expect(lines[0]).toBe(
      'whippet: email to ada@example.com: "Welcome, Ada" kept in the dev outbox (DevTools, Emails).',
    );
    expect(mail.templates).toBe("app/emails");
    // A transport that is set is checked even when it is not used.
    expect(() => defineMailer({ from: "a@b.test", transport: "ftp://x" }, { production: false })).toThrow(
      "is not a transport",
    );
  });

  test("sends through the transport in production, with retries for transient failures", async () => {
    const { transport, sent } = flaky(2);
    const mail = defineMailer({ from: "hi@acme.test", transport, backoff: "2s" }, production);
    // The retries wait on timers; fake timers move them on instead of sleeping (decision 0642).
    jest.useFakeTimers();
    let sending: ReturnType<typeof mail.send>;
    try {
      sending = mail.send(Welcome, props, {
        to: "ada@example.com",
        cc: "c@x.test",
        bcc: "b@x.test",
        from: "Other <o@acme.test>",
        replyTo: "r@x.test",
        subject: "Custom",
        preheader: "Pre",
        context: {},
      });
      // Two fixed waits of 2 seconds, with up to 25% jitter each.
      await jest.advanceTimersByTimeAsync(1000);
      expect(sent).toHaveLength(0);
      await jest.advanceTimersByTimeAsync(5000);
    } finally {
      jest.useRealTimers();
    }
    const result = await sending;
    expect(result.id).toBe("id-1");
    expect(sent[0]?.from.name).toBe("Other");
    expect(sent[0]?.subject).toBe("Custom");
    const permanent = flaky(1, new EmailDeliveryError("rejected", { transient: false }));
    const strict = defineMailer({ from: "hi@acme.test", transport: permanent.transport }, production);
    await expect(strict.send(Welcome, props, { to: "a@x.test" })).rejects.toThrow("rejected");
    const raw = await mail.sendMessage({ to: "a@x.test", subject: "Raw", html: "<p>x</p>", text: "x" });
    expect(raw.message.from.address).toBe("hi@acme.test");
  });

  test("needs a transport in production and checks its options", () => {
    expect(() => defineMailer({ from: "hi@acme.test" }, production)).toThrow("there is no transport");
    expect(
      defineMailer({ from: "hi@acme.test" }, { production: true, env: { WHIPPET_EMAIL_TRANSPORT: "resend://k" } })
        .transport.name,
    ).toBe("resend");
    expect(defineMailer({ from: "hi@acme.test", transport: "test" }, production).outbox).not.toBeNull();
    expect(
      defineMailer({ from: "hi@acme.test", outbox: false, transport: "test" }, { production: false }).transport.name,
    ).toBe("test");
    expect(() => defineMailer({ from: "hi@acme.test", retries: -1, transport: "test" })).toThrow("email.retries");
    expect(() => defineMailer({ from: "hi@acme.test", backoff: 0, transport: "test" })).toThrow("email.backoff");
    expect(() => defineMailer({ from: "hi@acme.test", backoff: { factor: 20 }, transport: "test" })).toThrow(
      "email.backoff.factor",
    );
    expect(() => defineMailer({ from: "hi\n@acme.test", transport: "test" })).toThrow("line break");
  });

  test("resolves transports from URLs and objects", () => {
    expect(resolveTransport("smtps://u:p@smtp.x.test").name).toBe("smtp");
    expect(resolveTransport("postmark://token").name).toBe("postmark");
    expect(resolveTransport("sendgrid://SG.key").name).toBe("sendgrid");
    expect(resolveTransport("mailgun://key@mg.x.test?region=eu").name).toBe("mailgun");
    expect(() => resolveTransport("mailgun://key")).toThrow("needs the sending domain");
    expect(resolveTransport({ provider: "resend", apiKey: "k" }).name).toBe("resend");
    const own: Transport = { name: "own", send: () => Promise.resolve({ id: null }) };
    expect(resolveTransport(own)).toBe(own);
    expect(() => resolveTransport("nope")).toThrow('"nope" is not a transport');
  });

  test("refuses an email without a subject", async () => {
    const mail = defineMailer({ from: "hi@acme.test", transport: "test" });
    const { component } = await import("../../src/server/component");
    const bare = component<Record<string, never>>({
      name: "B",
      id: "test/B",
      render: () => Promise.resolve("<p>x</p>"),
    });
    await expect(mail.send(bare, {}, { to: "a@x.test" })).rejects.toThrow("test/B has no subject");
  });
});

describe("the queue", () => {
  // The jobs state is shared by the whole process; an app built by an earlier test file may have left its own
  // (now closed) backend there.
  beforeEach(() => {
    jobsState().backend = memoryBackend();
  });

  // One queue system (decision 0579): a queued message is the job `email:send` on the queue `email`.
  afterEach(() => {
    setJobsClock(null);
  });

  test("queues messages as jobs, delivers them on flush, and backs off on transient failures", async () => {
    let now = 1_000_000;
    setJobsClock(() => now);
    const { transport, sent } = flaky(1);
    const lines: string[] = [];
    const mail = defineMailer(
      { from: "hi@acme.test", transport, queue: { interval: 1, retries: 1 } },
      { production: true, env: {}, log: (line) => lines.push(line) },
    );
    const queued = await mail.send(Welcome, props, { to: "ada@example.com" });
    expect(queued.queued).toBe(true);
    const [waiting] = await jobsState().backend.list("waiting", 10);
    expect(waiting).toMatchObject({ id: queued.id, name: "email:send", queue: "email" });
    expect(await mail.flush()).toBe(0);
    const [retry] = await jobsState().backend.list("waiting", 10);
    expect(retry?.attempts).toBe(1);
    // Not due yet: the first retry waits one interval.
    expect(await mail.flush()).toBe(0);
    now += 1000;
    expect(await mail.flush()).toBe(1);
    expect(sent).toHaveLength(1);
    // `queue: false` on one message sends it now.
    expect((await mail.send(Welcome, props, { to: "a@x.test", queue: false })).queued).toBe(false);

    const failing = flaky(5);
    const giveUp = defineMailer(
      { from: "hi@acme.test", transport: failing.transport, queue: { retries: 0 } },
      { production: true, env: {}, log: (line) => lines.push(line) },
    );
    await giveUp.sendMessage({ to: "a@x.test", subject: "S", html: "x", text: "x" });
    await giveUp.flush();
    expect(await jobsState().backend.list("failed", 10)).toHaveLength(1);
    expect(lines.at(-1)).toMatch(/failed after 1 tries: busy$/);
    await jobsState().backend.flushFailed(null);
  });

  test("a failure that will not pass fails the job at once; start and stop leave delivery to the job workers", async () => {
    const lines: string[] = [];
    const refused = flaky(5, new EmailDeliveryError("no such user", { transient: false }));
    const mail = defineMailer(
      { from: "hi@acme.test", transport: refused.transport, queue: { worker: false } },
      { production: true, env: {}, log: (line) => lines.push(line) },
    );
    mail.start();
    mail.stop();
    await mail.sendMessage({ to: "a@x.test", subject: "S", html: "x", text: "x" });
    expect(await mail.flush()).toBe(0);
    const [failed] = await jobsState().backend.list("failed", 10);
    expect(failed?.attempts).toBe(1);
    expect(failed?.error).toBe("no such user");
    expect(lines.at(-1)).toMatch(/failed after 1 tries: no such user$/);
    await jobsState().backend.flushFailed(null);
  });
});

describe("sendEmail and mailer()", () => {
  test("use the configured mailer and explain when there is none", async () => {
    expect(() => mailer()).toThrow("there is no mailer");
    configureMailer(defineMailer({ from: "hi@acme.test", transport: "test" }));
    await sendEmail(Welcome, props, { to: "ada@example.com" });
    expect(mailer().outbox?.messages).toHaveLength(1);
  });
});

describe("DevTools sections", () => {
  const root = join(import.meta.dir, "..", "flags", "fixture");

  test("Emails previews templates with samples and shows sent messages; Flags sets overrides", async () => {
    const mail = defineMailer({ from: "hi@acme.test", transport: "test" });
    const store = createStorage({ "": memoryDriver() });
    const flags = createFlagState({ beta: { allow: ["a", () => true], description: "B" } }, () => store);
    registerAppSections({ root, flags, mailer: mail });
    const sent = await mail.send(Welcome, props, { to: "ada@example.com" });
    const data = await sectionsData();
    expect(data.emails).toMatchObject({ configured: true, outbox: true, templates: ["Hello"] });
    const emails = devtoolsSection("emails");
    expect(await emails?.view?.(new URLSearchParams("template=Hello"))).toContain("Hello, Ada!");
    expect(await emails?.view?.(new URLSearchParams("template=Hello&format=text"))).toContain("Subject: Hello, Ada");
    expect(await emails?.view?.(new URLSearchParams("template=../secrets"))).toBeNull();
    expect(await emails?.view?.(new URLSearchParams(`sent=${sent.id ?? ""}`))).toContain("<!doctype html>");
    expect(await emails?.view?.(new URLSearchParams(`sent=${sent.id ?? ""}&format=text`))).toContain("<pre");
    expect(await emails?.view?.(new URLSearchParams("sent=nope"))).toBeNull();
    const section = devtoolsSection("flags");
    expect(await section?.act?.({ action: "set", name: "beta", value: true })).toEqual({ ok: true });
    await section?.act?.({ action: "set", name: "beta", value: false, identity: "u1" });
    expect(section?.data()).toMatchObject({
      flags: [
        { name: "beta", allow: ["a", "(function)"], override: true, identities: { u1: false }, description: "B" },
      ],
    });
    await expect(section?.act?.({ action: "set", name: "beta", value: "yes" })).rejects.toThrow("Send {");
  });

  test("Emails works without a mailer and reports templates that fail", async () => {
    registerAppSections({
      root: join(import.meta.dir, "fixtures"),
      flags: createFlagState({}, () => createStorage({})),
      mailer: null,
    });
    const emails = devtoolsSection("emails");
    expect(emails?.data()).toMatchObject({ configured: false, outbox: false, sent: [] });
    expect(await emails?.view?.(new URLSearchParams("template=Welcome"))).toBeNull();
    registerAppSections({
      root: join(import.meta.dir, "nowhere"),
      flags: createFlagState({}, () => createStorage({})),
      mailer: null,
    });
    expect(devtoolsSection("emails")?.data()).toMatchObject({ templates: [] });
    registerAppSections({
      root: join(import.meta.dir, ".."),
      flags: createFlagState({}, () => createStorage({})),
      mailer: defineMailer({ from: "a@b.test", transport: "test", templates: "email/fixtures" }),
    });
    expect(await devtoolsSection("emails")?.view?.(new URLSearchParams("template=Broken"))).toContain(
      "Broken did not render",
    );
  });

  test("the app endpoint and the dev server pass actions and views through", async () => {
    const mail = defineMailer({ from: "hi@acme.test", transport: "test" });
    registerAppSections({
      root,
      flags: createFlagState({ beta: {} }, () => createStorage({ "": memoryDriver() })),
      mailer: mail,
    });
    const token = "t0k";
    const app = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (request) => devtoolsData(request, token) ?? new Response("app"),
    });
    try {
      const headers = { [DEVTOOLS_TOKEN_HEADER]: token };
      const base = `http://127.0.0.1:${String(app.port)}${DEVTOOLS_DATA_PATH}`;
      expect((await fetch(`${base}?view=emails&template=Hello`, { headers })).status).toBe(200);
      expect((await fetch(`${base}?view=nope`, { headers })).status).toBe(404);
      const post = (body: string) => fetch(base, { method: "POST", headers, body });
      expect((await post("x")).status).toBe(400);
      expect((await post('{"section":"nope"}')).status).toBe(404);
      expect((await post('{"section":"flags","action":"set","name":"beta","value":"x"}')).status).toBe(400);
      expect(await (await post('{"section":"flags","action":"set","name":"beta","value":true}')).json()).toEqual({
        ok: true,
      });

      // The dev server's side: only local, same-origin requests, forwarded with the token.
      let port = app.port ?? null;
      const devtools = createDevtools({ root, problems: () => null, appPort: () => port });
      const local = { requestIP: () => ({ address: "127.0.0.1" }) };
      const dev = (path: string, init: RequestInit = {}) =>
        devtools.handle(
          new Request(`http://localhost:3000/__whippet/devtools/${path}`, {
            ...init,
            headers: { host: "localhost:3000", ...(init.headers as Record<string, string> | undefined) },
          }),
          local,
        );
      // The token is the dev server's own, so the app answers 403 here; the forwarding itself is what is tested.
      expect((await dev("view?view=emails&template=Hello")).headers.get("content-security-policy")).toContain(
        "sandbox",
      );
      const json = { "content-type": "application/json", origin: "http://localhost:3000" };
      expect(
        (await dev("act", { method: "POST", headers: { origin: "http://localhost:3000" }, body: "{}" })).status,
      ).toBe(415);
      expect((await dev("act", { method: "POST", headers: json, body: "{}" })).status).toBe(403);
      port = null;
      expect((await dev("view?view=emails")).status).toBe(503);
      expect((await dev("act", { method: "POST", headers: json, body: "{}" })).status).toBe(503);
    } finally {
      void app.stop(true);
    }
  });
});
