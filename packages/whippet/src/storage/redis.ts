/**
 * The Redis driver (decision 0404), on Bun's built-in `RedisClient`, so it needs no dependency. Values shared by
 * every process and machine that use the same server; expiry is Redis's own (`PXAT`).
 */
import type { StorageDriver } from "./driver";

/**
 * The part of a Redis client the driver uses: Bun's `RedisClient` has it, and so can a test double.
 *
 * @example
 * ```ts
 * const client: RedisLike = new Bun.RedisClient("redis://localhost:6379");
 * ```
 */
export interface RedisLike {
  send(command: string, args: string[]): Promise<unknown>;
  close?(): void;
}

/**
 * Options of {@link redisDriver}.
 *
 * @example
 * ```ts
 * const options: RedisDriverOptions = { url: Bun.env.REDIS_URL, base: "shop" };
 * ```
 */
export interface RedisDriverOptions {
  /** Server address. Defaults to `REDIS_URL`, else `redis://localhost:6379` (Bun's default). */
  readonly url?: string;
  /** Prefix of every key in Redis, so several apps can share a server. Defaults to `"whippet"`. */
  readonly base?: string;
  /** A client to use instead of opening one; it is not closed when the app stops. */
  readonly client?: RedisLike;
}

/**
 * Compare-and-delete and compare-and-extend of a lock (decision 0702). Plain commands cannot check the holder and
 * change the key in one step, and `WATCH` does not work on a client that pipelines other callers' commands.
 */
export const RELEASE_SCRIPT =
  'if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) end return 0';
/** See {@link RELEASE_SCRIPT}. */
export const RENEW_SCRIPT =
  'if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("PEXPIRE", KEYS[1], ARGV[2]) end return 0';

/** Escapes the glob characters of Redis `MATCH` patterns. */
function globEscape(text: string): string {
  return text.replace(/[*?[\]\\]/g, "\\$&");
}

/**
 * A driver that keeps values in Redis under `<base>:<key>`. Listing keys uses `SCAN`, never `KEYS`, so it does
 * not block the server.
 *
 * @example
 * ```ts
 * import { createStorage, redisDriver } from "whippet-lang/storage";
 * const store = createStorage({ cache: redisDriver({ url: Bun.env.REDIS_URL }) });
 * ```
 */
export function redisDriver(options: RedisDriverOptions = {}): StorageDriver {
  const base = options.base ?? "whippet";
  const own = options.client === undefined;
  const client: RedisLike = options.client ?? new Bun.RedisClient(options.url ?? Bun.env.REDIS_URL);
  const full = (key: string): string => `${base}:${key}`;
  const scan = async (prefix: string): Promise<string[]> => {
    const found: string[] = [];
    let cursor = "0";
    do {
      const reply = await client.send("SCAN", [cursor, "MATCH", `${globEscape(full(prefix))}*`, "COUNT", "200"]);
      if (!Array.isArray(reply) || reply.length !== 2) throw new Error("whippet: storage: unexpected SCAN reply.");
      const next: unknown = reply[0];
      const keys: unknown = reply[1];
      cursor = String(next);
      for (const key of Array.isArray(keys) ? keys : []) {
        if (typeof key === "string") found.push(key.slice(base.length + 1));
      }
    } while (cursor !== "0");
    return found;
  };
  return {
    name: "redis",
    shared: true,
    async acquire(key, ttl) {
      const token = crypto.randomUUID();
      const taken = await client.send("SET", [full(key), token, "NX", "PX", String(ttl)]);
      if (taken !== "OK") return null;
      // One counter for every lock under this base, outside `<base>:` so listing and clearing never see it.
      const fence = Number(await client.send("INCR", [`${base}#locks-fence`]));
      return {
        fence,
        renew: async (more: number) =>
          Number(await client.send("EVAL", [RENEW_SCRIPT, "1", full(key), token, String(more)])) === 1,
        async release() {
          await client.send("EVAL", [RELEASE_SCRIPT, "1", full(key), token]);
        },
      };
    },
    async increment(key, window) {
      // INCR, then PEXPIRE when this count opened the window. A process that stops between the two leaves a key
      // without expiry, which the PTTL check of the next count repairs.
      const count = Number(await client.send("INCR", [full(key)]));
      if (count === 1) await client.send("PEXPIRE", [full(key), String(window)]);
      let left = Number(await client.send("PTTL", [full(key)]));
      if (left < 0) {
        await client.send("PEXPIRE", [full(key), String(window)]);
        left = window;
      }
      return { count, resetAt: Date.now() + left };
    },
    async get(key) {
      const value = await client.send("GET", [full(key)]);
      return typeof value === "string" ? value : null;
    },
    async set(key, value, expiresAt) {
      const args = expiresAt === undefined ? [full(key), value] : [full(key), value, "PXAT", String(expiresAt)];
      await client.send("SET", args);
    },
    has: async (key) => Number(await client.send("EXISTS", [full(key)])) > 0,
    async remove(key) {
      await client.send("DEL", [full(key)]);
    },
    keys: scan,
    async clear(prefix) {
      const keys = await scan(prefix);
      for (let i = 0; i < keys.length; i += 500) {
        await client.send("DEL", keys.slice(i, i + 500).map(full));
      }
    },
    close() {
      if (own) client.close?.();
    },
  };
}
