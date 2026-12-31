/**
 * `whippet-lang/auth`: small sign-in helpers that are easy to get subtly wrong (decisions 0006 and 0104).
 * Apps that do their own auth never load this module.
 */
import { redirect, type Session } from "./index";
import { Forbidden } from "./server/forbidden";
import { parseDuration, type DurationString } from "./session/duration";
import type { SessionHandle } from "./session/types";
import { windowCounter } from "./storage/counter";

export { Forbidden, isForbidden } from "./server/forbidden";

/**
 * Anything that carries the request's session: `ctx` in `@server`, `whippet` or the route context in Elysia.
 *
 * @example
 * ```ts
 * const holder: WithSession = { session };
 * ```
 */
export interface WithSession {
  readonly session: SessionHandle;
}

/**
 * Returns the session data, or throws a redirect to the login path (the plugin's `auth.loginPath`, default
 * `/login`) when there is no valid session. The plugin turns the redirect into a 303.
 *
 * @example
 * ```ts
 * app.get("/account", ({ session, render }) => render(Account, { userId: requireSession({ session }).userId }));
 * ```
 */
export function requireSession(ctx: WithSession): Session {
  const data = ctx.session.data;
  if (!data) throw redirect(ctx.session.loginPath);
  return data;
}

/**
 * Requires a session whose user currently has `role` (or one of several roles). The role is read through
 * `loadRole` on every call, never from the session, so a role taken away, or a deleted user, takes effect on the
 * next request even with the cookie store (decision 0104). When `loadRole` returns `null` or `undefined` the
 * user is gone: the session is cleared and the visitor sent to the login path. A signed-in user without the
 * role gets a {@link Forbidden} error, which the plugin answers with 403.
 *
 * @example
 * ```ts
 * const currentRole = (s: Session) => findUser(s.userId)?.role;
 *
 * app.get("/admin/users", async ({ session, render }) => {
 *   await requireRole({ session }, "admin", currentRole);
 *   return render(Users, {});
 * });
 * ```
 */
export async function requireRole<Role>(
  ctx: WithSession,
  role: Role | readonly Role[],
  loadRole: (session: Session) => Role | null | undefined | Promise<Role | null | undefined>,
): Promise<Session> {
  const data = requireSession(ctx);
  const current = await loadRole(data);
  if (current === null || current === undefined) {
    await ctx.session.clear();
    throw redirect(ctx.session.loginPath);
  }
  // `Role | readonly Role[]` cannot be narrowed by Array.isArray when Role itself may be an array type.
  const allowed = Array.isArray(role) ? (role as readonly Role[]) : [role as Role];
  if (!allowed.includes(current)) throw new Forbidden();
  return data;
}

/**
 * Hashes a password with `Bun.password` (argon2id, with a random salt). Store the result; never the password.
 *
 * @example
 * ```ts
 * db.query("UPDATE users SET passwordHash = ? WHERE id = ?").run(await hashPassword(body.password), userId);
 * ```
 */
export function hashPassword(password: string): Promise<string> {
  return Bun.password.hash(password);
}

let dummyHash: Promise<string> | undefined;

/**
 * Checks a password against a stored hash. Pass `null` for an unknown user: the password is then checked
 * against a dummy hash and the result is always `false`, so the response time does not reveal which accounts
 * exist.
 *
 * @example
 * ```ts
 * const user = findUserByEmail(body.email);
 * if (!(await verifyPassword(body.password, user?.passwordHash ?? null))) return "Wrong email or password.";
 * ```
 */
export async function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  dummyHash ??= Bun.password.hash(crypto.randomUUID());
  const valid = await Bun.password.verify(password, hash ?? (await dummyHash));
  return hash !== null && valid;
}

/**
 * What {@link rateLimit} needs from the route context to find the client's address.
 *
 * @example
 * ```ts
 * const ctx: RateLimitContext = { request, server: null };
 * ```
 */
export interface RateLimitContext {
  readonly request: Request;
  readonly server: { requestIP(request: Request): { readonly address: string } | null } | null;
}

/**
 * Options of {@link rateLimit}.
 *
 * @example
 * ```ts
 * const options: RateLimitOptions<{ body: { email: string } }> = { window: "15m", max: 5, key: ({ body }) => body.email };
 * ```
 */
export interface RateLimitOptions<Ctx> {
  /** Length of a window: seconds, or a string such as `"15m"`. */
  readonly window: number | DurationString;
  /** Requests allowed per key and window. */
  readonly max: number;
  /**
   * Who is counted. Defaults to the client's IP address from Bun's server (an IPv6 address by its /64 network,
   * see {@link addressKey}); request headers are never read, so a client cannot choose its own key. Behind a
   * proxy that is the proxy's address, so pass a key that reads your proxy's header, or the account being signed
   * in to. With `X-Forwarded-For`, use the entry your own proxy appended (the last one for a single proxy), never
   * the first: the client writes everything before it.
   */
  readonly key?: (ctx: Ctx & RateLimitContext) => string | Promise<string>;
  /**
   * Names the counts in shared storage (decision 0705). Limits with the same `window` and `max` on the same route
   * share counts unless they have different names. Defaults to the window and `max`.
   */
  readonly name?: string;
}

/**
 * The rate-limit key for a client address. An IPv4 address (also written as IPv4-mapped IPv6) counts on its own.
 * An IPv6 address counts by its /64 network: one subscriber is usually given a whole /64, so counting single
 * addresses would let them make 2^64 fresh keys (decision 0201).
 *
 * @example
 * ```ts
 * addressKey("203.0.113.7"); // "203.0.113.7"
 * addressKey("2001:db8:1:2:aaaa::1"); // "2001:db8:1:2::/64"
 * ```
 */
export function addressKey(address: string): string {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if (mapped?.[1] !== undefined) return mapped[1];
  if (!address.includes(":")) return address;
  // Drop a zone (`fe80::1%eth0`), then expand `::` to the missing groups to read the first four.
  const bare = address.split("%")[0] ?? address;
  const [head = "", tail] = bare.split("::");
  const left = head === "" ? [] : head.split(":");
  const right = tail === undefined || tail === "" ? [] : tail.split(":");
  const groups = [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  const prefix = groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16));
  return `${prefix.join(":")}::/64`;
}

/**
 * Creates a hook for Elysia's `beforeHandle` that allows `max` requests per key in each fixed `window` and
 * answers the rest with `429 Too Many Requests` and `Retry-After`. Counts are kept in the app's storage when
 * it is shared (SQLite, Redis or Postgres at `ratelimit`), so every process counts together, else in this process.
 *
 * @example
 * ```ts
 * app.post("/login", signIn, {
 *   body: t.Object({ email: t.String(), password: t.String() }),
 *   beforeHandle: rateLimit({ window: "15m", max: 10 }),
 * });
 * ```
 */
export function rateLimit<Ctx extends object = object>(
  options: RateLimitOptions<Ctx>,
): (ctx: Ctx & RateLimitContext) => Promise<Response | undefined> {
  const windowMs = parseDuration(options.window, "rateLimit({ window })") * 1000;
  if (!Number.isSafeInteger(options.max) || options.max < 1) {
    throw new Error(`rateLimit({ max }): ${String(options.max)} must be a whole number of at least 1.`);
  }
  const key = options.key ?? ((ctx) => addressKey(ctx.server?.requestIP(ctx.request)?.address ?? "unknown"));
  // In the storage when it is shared (SQLite, Redis, Postgres), else in this process (decision 0705).
  const hit = windowCounter(`auth:${options.name ?? `${String(windowMs)}:${String(options.max)}`}`, windowMs);

  return async (ctx) => {
    const now = Date.now();
    // Elysia names the matched route; counting per route keeps two limited routes apart.
    const route: unknown = Reflect.get(ctx, "route");
    const entry = await hit(`${typeof route === "string" ? route : ""} ${await key(ctx)}`);
    if (entry.count <= options.max) return undefined;
    return new Response("Too many requests. Try again later.", {
      status: 429,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "retry-after": Math.ceil((entry.resetAt - now) / 1000).toString(),
      },
    });
  };
}
