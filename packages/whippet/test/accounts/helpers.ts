/**
 * A small app with accounts for the tests (decisions 0560 to 0569), and helpers that post forms and carry cookies
 * the way a browser does.
 */
import { Elysia } from "elysia";
import { accountsSettled, memoryAccountStore, type AccountsOptions } from "../../src/accounts/index";
import { mailer } from "../../src/email/mailer";
import { whippet } from "../../src/elysia";

export const SECRET = "test-only-secret-of-at-least-32-bytes!!";

/** An app with accounts, sessions and the test outbox. */
export function accountsApp(accounts: AccountsOptions = {}, extra: Record<string, unknown> = {}) {
  return new Elysia().use(
    whippet({
      secret: SECRET,
      session: {},
      email: { from: "Test <hello@example.com>", transport: "test" },
      accounts: { store: memoryAccountStore(), ...accounts },
      ...extra,
    }),
  );
}

interface App {
  handle(request: Request): Promise<Response>;
}

/** A browser: keeps cookies between requests and sends same-origin form posts. */
export function browser(app: App) {
  const jar = new Map<string, string>();
  const cookieHeader = () => [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
  const keep = (response: Response) => {
    for (const line of response.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const at = pair.indexOf("=");
      const name = pair.slice(0, at);
      const value = pair.slice(at + 1);
      if (value === "" || /max-age=0/i.test(line)) jar.delete(name);
      else jar.set(name, value);
    }
    return response;
  };
  return {
    jar,
    async get(path: string, headers: Record<string, string> = {}) {
      return keep(
        await app.handle(new Request(`http://localhost${path}`, { headers: { cookie: cookieHeader(), ...headers } })),
      );
    },
    async post(
      path: string,
      fields: Record<string, string | readonly string[]> = {},
      headers: Record<string, string> = {},
    ) {
      const body = new URLSearchParams();
      for (const [key, value] of Object.entries(fields)) {
        for (const item of typeof value === "string" ? [value] : value) body.append(key, item);
      }
      return keep(
        await app.handle(
          new Request(`http://localhost${path}`, {
            method: "POST",
            headers: {
              "content-type": "application/x-www-form-urlencoded",
              origin: "http://localhost",
              "sec-fetch-site": "same-origin",
              cookie: cookieHeader(),
              ...headers,
            },
            body,
          }),
        ),
      );
    },
    async text(path: string) {
      return (await this.get(path)).text();
    },
  };
}

/** The last email to `address`, after the work started by the last response is done. */
export async function lastEmail(address: string) {
  await accountsSettled();
  const entry = mailer().outbox?.last(address);
  if (entry === undefined) return null;
  const text = entry.message.text;
  const link = /https?:\/\/[^\s)]+/.exec(text)?.[0] ?? null;
  const code = /\b\d{6}\b/.exec(text)?.[0] ?? null;
  return { subject: entry.message.subject, text, link, code };
}

/** The path and query of a link. */
export const pathOf = (link: string) => {
  const url = new URL(link);
  return url.pathname + url.search;
};
