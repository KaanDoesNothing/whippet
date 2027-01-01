/**
 * The shapes shared by the session stores, the per-request session and the Elysia plugin.
 */
import type { Mailer } from "../email/mailer";
import type { Logger } from "../log/logger";
import type { Context, Flags, RuntimeConfig, Session } from "../index";
import type { Storage } from "../storage/storage";
import type { DurationString } from "./duration";

/**
 * One session as a server-side store keeps it. `expiresAt` is a Unix time in milliseconds; the session handle
 * ignores records past it even when a store returns them.
 *
 * @example
 * ```ts
 * const stored: StoredSession = { data: { userId: 1 }, expiresAt: Date.now() + 8 * 3600_000 };
 * ```
 */
export interface StoredSession {
  readonly data: Session;
  readonly expiresAt: number;
}

/**
 * A server-side session store: `sqliteSessionStore(db)`, `postgresSessionStore(db)`, `memorySessionStore()`, or
 * your own. Keys are the SHA-256 hash of the cookie's random token (base64url), never the token itself, so reading the store does not reveal sessions
 * anyone could use. Methods may be synchronous or return promises.
 *
 * @example
 * ```ts
 * const redisStore: SessionStore = {
 *   get: async (id) => JSON.parse((await redis.get(`s:${id}`)) ?? "null") as StoredSession | null,
 *   set: async (id, session) => void (await redis.set(`s:${id}`, JSON.stringify(session), { PXAT: session.expiresAt })),
 *   delete: async (id) => void (await redis.del(`s:${id}`)),
 * };
 * ```
 */
export interface SessionStore {
  get(id: string): StoredSession | null | undefined | Promise<StoredSession | null | undefined>;
  set(id: string, session: StoredSession): void | Promise<void>;
  delete(id: string): void | Promise<void>;
}

/**
 * The plugin's `session` option. Every field is optional: `session: {}` is an encrypted cookie that lasts 8 hours.
 *
 * @example
 * ```ts
 * const session: SessionOptions = { store: sqliteSessionStore(db), maxAge: "8h", rolling: true };
 * ```
 */
export interface SessionOptions {
  /**
   * Where sessions live. `"cookie"` (the default) keeps the data in an AES-256-GCM encrypted cookie of at most
   * about 4 KB that cannot be revoked before it expires. A {@link SessionStore} (`sqliteSessionStore(db)`,
   * `postgresSessionStore(db)` or your own) keeps it on the server; the cookie then holds only a random token.
   */
  readonly store?: "cookie" | SessionStore;
  /** How long a session lasts: seconds, or a string such as `"8h"`. Defaults to `"8h"`. */
  readonly maxAge?: number | DurationString;
  /** Extend the expiry on every request (at most once a minute). Defaults to `false`. */
  readonly rolling?: boolean;
  /** Cookie name, prefixed with `__Host-` in production. Defaults to `whippet_session`. */
  readonly cookieName?: string;
}

/**
 * The session of the current request: `session` in Elysia routes and `ctx.session` in `@server` blocks.
 *
 * @example
 * ```ts
 * app.post("/login", async ({ body, session, redirect }) => {
 *   const user = await checkPassword(body.email, body.password);
 *   if (!user) return "Wrong email or password.";
 *   await session.set({ userId: user.id }); // a new id: prevents session fixation
 *   return redirect("/admin", 303);
 * });
 * ```
 */
export interface SessionHandle {
  /**
   * A public identifier of the session, or `null` when signed out. It is not the cookie value: for server stores
   * it is the token's SHA-256 hash, so it is safe in logs and signed snapshots. It changes on `set` and `regenerate`.
   */
  readonly id: string | null;
  /** The session data, or `null` when there is no valid session. */
  readonly data: Session | null;
  /** Where `requireSession` sends visitors without a session (the plugin's `auth.loginPath`, default `/login`). */
  readonly loginPath: string;
  /** Starts a new session with `data` under a new id, replacing any current one. Use it on sign-in. */
  set(data: Session): Promise<void>;
  /** Ends the session and removes the cookie. Use it on sign-out. */
  clear(): Promise<void>;
  /** Moves the current data to a new id, keeping its expiry. Use it after a privilege change. No-op when signed out. */
  regenerate(): Promise<void>;
}

/**
 * The resolved context: the application's {@link Context} plus the request's session. It is `whippet` in Elysia
 * routes, and what `identity` receives. `session` is not enumerable, so spreading or serialising the context
 * never copies it.
 *
 * @example
 * ```ts
 * const identity = (ctx: ResolvedContext) => ctx.session.id ?? "guest";
 * ```
 */
export type ResolvedContext = Context & {
  readonly session: SessionHandle;
  /** The app's runtime config (decision 0415). */
  readonly config: RuntimeConfig;
  /** The app's storage (decision 0405). */
  readonly storage: Storage;
  /** The request's feature flags (decision 0548). */
  readonly flags: Flags;
  /** The app's mailer (decision 0546); throws when the `email` option is missing. */
  readonly email: Mailer;
  /** The app's logger with the request id on every record (decision 0584); a context field named `log` wins. */
  readonly log: Logger;
  /**
   * Aborts when the client goes away, and on a streamed page when it stops reading or the page is complete while
   * loads still run; its `reason` is an `AbortError` saying which (decision 0825). Pass it to `fetch`, queries
   * (`db.withSignal(ctx.signal)`) and other slow calls so they stop for nobody. A context field named `signal` wins.
   */
  readonly signal: AbortSignal;
};
