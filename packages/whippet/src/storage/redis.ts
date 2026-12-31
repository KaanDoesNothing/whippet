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
