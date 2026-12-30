/**
 * The per-request session: reads the cookie once, and writes it on `set`, `clear`, `regenerate` and renewal.
 * Kept free of Elysia; the plugin passes a {@link CookieIO} over its cookie jar (decision 0101).
 */
import type { Session } from "../index";
import { aesKeys, type Keyring } from "../server/keys";
import { open, seal } from "./cookie";
import { parseDuration } from "./duration";
import type { SessionHandle, SessionOptions, SessionStore } from "./types";

const DEFAULT_MAX_AGE = "8h";
const DEFAULT_COOKIE = "whippet_session";
/** Rolling sessions are renewed at most once a minute, so busy pages do not rewrite the cookie on every request. */
const RENEW_AFTER_MS = 60_000;
/** Server-store tokens are 32 random bytes in base64url. */
const TOKEN = /^[\w-]{43}$/;

/**
 * Reads and writes the session cookie of one request. `maxAge` is in whole seconds.
 *
 * @example
 * ```ts
 * const io: CookieIO = { read: () => jar.value, write: (value, maxAge) => jar.set({ value, maxAge }), remove: () => jar.remove() };
 * ```
 */
export interface CookieIO {
  read(): string | undefined;
  write(value: string, maxAge: number): void;
  remove(): void;
}

/** A session as loaded from the cookie: its public id, data, expiry and the cookie value that carries it. */
interface Loaded {
  readonly id: string;
  readonly data: Session;
  readonly expiresAt: number;
  readonly value: string;
  /** Opened with an older key, so it should be written again with the primary key. */
  readonly rotated: boolean;
}

/** Where sessions live: in the cookie itself or in a server-side store. */
interface Backend {
  load(value: string, now: number): Promise<Loaded | null>;
  /** Writes `data` under a new id; the previous session, if any, is gone afterwards. */
  create(previous: Loaded | null, data: Session, expiresAt: number): Promise<Loaded>;
  /** Writes the same id and data with a new expiry. */
  renew(current: Loaded, expiresAt: number): Promise<Loaded>;
  destroy(current: Loaded): Promise<void>;
}

/**
 * The session configuration the plugin resolves once at startup.
 *
 * @example
 * ```ts
 * const config = sessionConfig({ maxAge: "8h" }, { secret, production: false, loginPath: "/login" });
 * ```
 */
export interface SessionConfig {
  readonly cookieName: string;
  readonly secure: boolean;
  readonly maxAge: number;
  readonly rolling: boolean;
  readonly loginPath: string;
  readonly backend: Backend;
}

const randomId = (bytes: number): string =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("base64url");

const hashToken = (token: string): string => new Bun.CryptoHasher("sha256").update(token).digest("base64url");

function cookieBackend(keys: Promise<Keyring>, cookieName: string): Backend {
  const write = async (id: string, data: Session, expiresAt: number): Promise<Loaded> => {
    const value = await seal(await keys, cookieName, { id, data, expiresAt });
    return { id, data, expiresAt, value, rotated: false };
  };
  return {
    async load(value, now) {
      const opened = await open(await keys, value);
      if (!opened || opened.payload.expiresAt <= now) return null;
      return { ...opened.payload, value, rotated: opened.rotated };
    },
    // A cookie session has nothing to delete on the server: the old cookie is replaced or removed.
    create: (_previous, data, expiresAt) => write(randomId(16), data, expiresAt),
    renew: (current, expiresAt) => write(current.id, current.data, expiresAt),
    destroy: () => Promise.resolve(),
  };
}

function storeBackend(store: SessionStore): Backend {
  return {
    async load(value, now) {
      if (!TOKEN.test(value)) return null;
      const id = hashToken(value);
      const stored = await store.get(id);
      // Checked here as well, so a custom store that returns expired rows cannot extend a session.
      if (!stored || stored.expiresAt <= now) return null;
      return { id, data: stored.data, expiresAt: stored.expiresAt, value, rotated: false };
    },
    async create(previous, data, expiresAt) {
      if (previous) await store.delete(previous.id);
      const value = randomId(32);
      const id = hashToken(value);
      await store.set(id, { data, expiresAt });
      return { id, data, expiresAt, value, rotated: false };
    },
    async renew(current, expiresAt) {
      await store.set(current.id, { data: current.data, expiresAt });
      return { ...current, expiresAt };
    },
    async destroy(current) {
      await store.delete(current.id);
    },
  };
}

/**
 * Resolves the `session` option once at startup: checks `maxAge` and `cookieName`, picks the store, and starts
 * deriving the session key. In production the cookie is `Secure` and named with the `__Host-` prefix.
 *
 * @example
 * ```ts
 * const config = sessionConfig({ store: memoryStore() }, { secret, production: true, loginPath: "/login" });
 * config.cookieName; // "__Host-whippet_session"
 * ```
 */
export function sessionConfig(
  options: SessionOptions,
  plugin: { readonly secret: string | readonly string[]; readonly production: boolean; readonly loginPath: string },
): SessionConfig {
  const base = options.cookieName ?? DEFAULT_COOKIE;
  if (!/^[\w.-]+$/.test(base) || base.startsWith("__")) {
    throw new Error(
      `whippet({ session: { cookieName } }): ${JSON.stringify(base)} must be letters, digits, "_", "-" or "." ` +
        `and must not start with "__".`,
    );
  }
  const cookieName = plugin.production ? `__Host-${base}` : base;
  const store = options.store ?? "cookie";
  const backend =
    store === "cookie" ? cookieBackend(aesKeys(plugin.secret, "session"), cookieName) : storeBackend(store);
  return {
    cookieName,
    secure: plugin.production,
    maxAge: parseDuration(options.maxAge ?? DEFAULT_MAX_AGE, "whippet({ session: { maxAge } })"),
    rolling: options.rolling ?? false,
    loginPath: plugin.loginPath,
    backend,
  };
}

/** Round-trips through JSON, so the data read later from any store is exactly the data seen in this request. */
function toJson(data: Session): Session {
  const value: unknown = data; // Checked as unknown: plain-JavaScript callers can pass anything.
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("session.set(data): data must be a plain object.");
  }
  // JSON.parse of JSON.stringify of a Session is that Session minus non-JSON values, which is what stores keep.
  return JSON.parse(JSON.stringify(data)) as Session;
}

/**
 * Opens the session of one request. An invalid, tampered, expired or unknown cookie counts as no session and is
 * removed. A valid one is written again when it was encrypted with an old key, or when it is rolling and more
 * than a minute has passed since it was last renewed.
 *
 * @example
 * ```ts
 * const session = await openSession(config, io);
 * if (session.data) console.log("signed in as", session.data.userId);
 * ```
 */
export async function openSession(config: SessionConfig, io: CookieIO, now = Date.now()): Promise<SessionHandle> {
  const { backend, maxAge } = config;
  const raw = io.read();
  let current = raw === undefined || raw === "" ? null : await backend.load(raw, now);
  if (raw && !current) io.remove();

  const write = (loaded: Loaded) => {
    current = loaded;
    io.write(loaded.value, Math.max(1, Math.ceil((loaded.expiresAt - Date.now()) / 1000)));
  };

  if (current) {
    const renewDue = config.rolling && current.expiresAt - now < maxAge * 1000 - RENEW_AFTER_MS;
    if (renewDue || current.rotated) {
      write(await backend.renew(current, renewDue ? now + maxAge * 1000 : current.expiresAt));
    }
  }

  return {
    get id() {
      return current?.id ?? null;
    },
    get data() {
      return current?.data ?? null;
    },
    loginPath: config.loginPath,
    async set(data) {
      write(await backend.create(current, toJson(data), Date.now() + maxAge * 1000));
    },
    async clear() {
      if (current) await backend.destroy(current);
      current = null;
      io.remove();
    },
    async regenerate() {
      if (current) write(await backend.create(current, current.data, current.expiresAt));
    },
  };
}

/**
 * The session handle used when the plugin has no `session` option: always signed out, and `set`, `clear` and
 * `regenerate` throw an error that says how to turn sessions on.
 *
 * @example
 * ```ts
 * const session = disabledSession("/login");
 * session.data; // null
 * ```
 */
export function disabledSession(loginPath: string): SessionHandle {
  const off = () =>
    Promise.reject(new Error("Sessions are off: pass a `session` option to whippet(), for example `session: {}`."));
  return { id: null, data: null, loginPath, set: off, clear: off, regenerate: off };
}
