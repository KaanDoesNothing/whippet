/**
 * Runs the admin example for its browser tests, in this process: `server.ts` exactly as the brief wrote it, on a
 * free port, with the in-memory database it creates. Because the server shares this process, a test can sign
 * people in, change roles and move orders through the example's own `db.ts` and `auth.ts`, as a second admin or
 * an operator would.
 */
import { db } from "../db";
import { signIn } from "../auth";

/** The password the seeded admin signs in with. */
export const ADMIN_PASSWORD = "test-only-admin-password";
/** The seeded admin's email (db.ts). */
export const ADMIN_EMAIL = "admin@example.com";

/** The running example. */
export interface AdminServer {
  readonly url: string;
  /** Gives a user a password and signs them in through `auth.ts`; returns the session token. */
  sessionFor(email: string): Promise<string>;
}

let started: Promise<AdminServer> | null = null;

function fail(email: string): never {
  throw new Error(`Could not sign in ${email}`);
}

/** A port nothing listens on right now; the example then listens on it. */
function freePort(): number {
  const probe = Bun.serve({ port: 0, fetch: () => new Response(null) });
  const port = probe.port;
  void probe.stop(true);
  if (port === undefined) throw new Error("No free port");
  return port;
}

async function start(): Promise<AdminServer> {
  // server.ts reads these when it starts, as it would from the shell.
  Bun.env.ADMIN_PASSWORD = ADMIN_PASSWORD;
  Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
  const port = freePort();
  Bun.env.PORT = String(port);
  // The brief's server listens when imported and exports only its type; importing it is starting it.
  await import("../server");
  const url = `http://127.0.0.1:${String(port)}`;
  return {
    url,
    async sessionFor(email) {
      // The seeded admin keeps the password the sign-in tests type; everyone else gets a fresh one.
      if (email === ADMIN_EMAIL) return (await signIn(email, ADMIN_PASSWORD)) ?? fail(email);
      const password = crypto.randomUUID();
      db.query("UPDATE users SET passwordHash = $hash WHERE email = $email").run({
        hash: await Bun.password.hash(password),
        email,
      });
      return (await signIn(email, password)) ?? fail(email);
    },
  };
}

/**
 * Starts the admin example once per process; later calls return the same server.
 *
 * @example
 * ```ts
 * const server = await startAdmin();
 * await page.goto(`${server.url}/login`);
 * ```
 */
export function startAdmin(): Promise<AdminServer> {
  started ??= start();
  return started;
}
