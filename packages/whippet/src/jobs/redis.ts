/**
 * The Redis backend (decision 0573), on Bun's built-in `RedisClient`: a queue shared by workers on several
 * machines. It uses plain commands, no Lua: a job is claimed by the worker whose `ZREM` removed it from a sorted
 * set (Redis answers 1 to exactly one caller), so two workers never lease the same job.
 *
 * Keys, under `<base>:jobs:`: `job:<id>` (the record as JSON), `delayed:<queue>` (scored by `runAt`),
 * `ready:<queue>` (due jobs, scored by priority then `runAt`), `running` (scored by lease end), `failed` (scored
 * by failure time), `key:<key>` (idempotency keys) and `queues` (a set of queue names).
 */
import type { RedisLike } from "../storage/redis";
import { byTurn, LEASE_EXPIRED, type JobRecord, type JobState, type QueueBackend } from "./backend";

/**
 * Options of {@link redisBackend}.
 *
 * @example
 * ```ts
 * const options: RedisBackendOptions = { url: Bun.env.REDIS_URL, base: "shop" };
 * ```
 */
export interface RedisBackendOptions {
  /** Server address. Defaults to `REDIS_URL`, else `redis://localhost:6379`. */
  readonly url?: string;
  /** Prefix of every key, so several apps can share a server. Defaults to `"whippet"`. */
  readonly base?: string;
  /** A client to use instead of opening one; it is not closed by `close()`. */
  readonly client?: RedisLike;
}

/** Due jobs sort by priority (higher first), then by `runAt`. Priorities are clamped to ±100 by `enqueue`. */
const readyScore = (job: JobRecord): number => -job.priority * 1e13 + job.runAt;

const strings = (reply: unknown): string[] =>
  Array.isArray(reply) ? reply.filter((item): item is string => typeof item === "string") : [];

/**
 * A backend that keeps jobs in Redis, shared by every process that uses the same server and `base`.
 *
 * @example
 * ```ts
 * import { redisBackend } from "whippet-lang/jobs";
 * const backend = redisBackend({ url: Bun.env.REDIS_URL });
 * ```
 */
export function redisBackend(options: RedisBackendOptions = {}): QueueBackend {
  const own = options.client === undefined;
  const client: RedisLike = options.client ?? new Bun.RedisClient(options.url ?? Bun.env.REDIS_URL);
  const prefix = `${options.base ?? "whippet"}:jobs:`;
  const k = (name: string): string => prefix + name;
  const send = (command: string, ...args: string[]): Promise<unknown> => client.send(command, args);

  const read = async (id: string): Promise<JobRecord | null> => {
    const text = await send("GET", k(`job:${id}`));
    // Records are only written by this module, as JSON of a JobRecord.
    return typeof text === "string" ? (JSON.parse(text) as JobRecord) : null;
  };
  const write = (job: JobRecord): Promise<unknown> => send("SET", k(`job:${job.id}`), JSON.stringify(job));
  const removed = async (set: string, id: string): Promise<boolean> => Number(await send("ZREM", k(set), id)) === 1;
  const queues = async (): Promise<string[]> => strings(await send("SMEMBERS", k("queues")));
  const toReady = async (job: JobRecord): Promise<void> => {
    await write(job);
    await send("ZADD", k(`ready:${job.queue}`), String(readyScore(job)), job.id);
  };
  const forget = async (job: JobRecord): Promise<void> => {
    await send("DEL", k(`job:${job.id}`));
    if (job.key !== null) await send("DEL", k(`key:${job.key}`));
  };
  const heldBy = async (id: string, worker: string): Promise<JobRecord | null> => {
    const job = await read(id);
    if (job?.state !== "running" || job.lockedBy !== worker) return null;
    return (await removed("running", id)) ? job : null;
  };

  /** Releases ran-out leases and moves due delayed jobs to their ready set. */
  const sweep = async (names: readonly string[], now: number): Promise<void> => {
    for (const id of strings(await send("ZRANGEBYSCORE", k("running"), "-inf", String(now)))) {
      if (!(await removed("running", id))) continue;
      const job = await read(id);
      if (job === null) continue;
      const base = { ...job, lockedBy: null, lockedUntil: null, error: LEASE_EXPIRED };
      if (job.attempts >= job.maxAttempts) {
        await write({ ...base, state: "failed", failedAt: now });
        await send("ZADD", k("failed"), String(now), id);
      } else {
        await toReady({ ...base, state: "waiting" });
      }
    }
    for (const queue of names) {
      const due = strings(await send("ZRANGEBYSCORE", k(`delayed:${queue}`), "-inf", String(now), "LIMIT", "0", "100"));
      for (const id of due) {
        if (!(await removed(`delayed:${queue}`, id))) continue;
        const job = await read(id);
        if (job !== null) await toReady(job);
      }
    }
  };

  const failedIds = async (id: string | null): Promise<string[]> =>
    id === null ? strings(await send("ZRANGE", k("failed"), "0", "-1")) : [id];

  return {
    name: "redis",
    async add(job, now) {
      const id = crypto.randomUUID();
      if (job.key !== null && (await send("SET", k(`key:${job.key}`), id, "NX")) === null) {
        const existing = await send("GET", k(`key:${job.key}`));
        if (typeof existing === "string" && (await read(existing)) !== null) return { id: existing, created: false };
        // The key outlived its job (deleted by hand): take it over.
        await send("SET", k(`key:${job.key}`), id);
      }
      const record: JobRecord = {
        ...job,
        id,
        attempts: 0,
        state: "waiting",
        lockedUntil: null,
        lockedBy: null,
        error: null,
        createdAt: now,
        failedAt: null,
      };
      await write(record);
      await send("SADD", k("queues"), job.queue);
      await send("ZADD", k(`delayed:${job.queue}`), String(job.runAt), id);
      return { id, created: true };
    },
    async reserve(names, now, lease, worker) {
      await sweep(names, now);
      // A few tries: another worker may claim the job this one picked between the look and the claim.
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const heads: JobRecord[] = [];
        for (const queue of names) {
          const [id] = strings(await send("ZRANGE", k(`ready:${queue}`), "0", "0"));
          const job = id === undefined ? null : await read(id);
          if (job !== null) heads.push(job);
        }
        const next = heads.sort(byTurn)[0];
        if (next === undefined) return null;
        if (!(await removed(`ready:${next.queue}`, next.id))) continue;
        const leased: JobRecord = {
          ...next,
          state: "running",
          attempts: next.attempts + 1,
          lockedBy: worker,
          lockedUntil: now + lease,
        };
        await write(leased);
        await send("ZADD", k("running"), String(now + lease), next.id);
        return leased;
      }
      return null;
    },
    async complete(id, worker) {
      const job = await heldBy(id, worker);
      if (job !== null) await forget(job);
    },
    async release(id, worker, runAt, error) {
      const job = await heldBy(id, worker);
      if (job === null) return;
      await write({ ...job, state: "waiting", runAt, error, lockedBy: null, lockedUntil: null });
      await send("ZADD", k(`delayed:${job.queue}`), String(runAt), id);
    },
    async fail(id, worker, error, now) {
      const job = await heldBy(id, worker);
      if (job === null) return;
      await write({ ...job, state: "failed", error, failedAt: now, lockedBy: null, lockedUntil: null });
      await send("ZADD", k("failed"), String(now), id);
    },
    async list(state, limit) {
      const ids: string[] = [];
      if (state === "failed") ids.push(...strings(await send("ZRANGE", k("failed"), "0", String(limit - 1), "REV")));
      else if (state === "running") ids.push(...strings(await send("ZRANGE", k("running"), "0", "-1")));
      else {
        for (const queue of await queues()) {
          ids.push(...strings(await send("ZRANGE", k(`ready:${queue}`), "0", "-1")));
          ids.push(...strings(await send("ZRANGE", k(`delayed:${queue}`), "0", "-1")));
        }
      }
      const jobs: JobRecord[] = [];
      for (const id of ids) {
        const job = await read(id);
        if (job !== null) jobs.push(job);
      }
      if (state !== "failed") jobs.sort(byTurn);
      return jobs.slice(0, limit);
    },
    async counts() {
      let waiting = 0;
      for (const queue of await queues()) {
        waiting += Number(await send("ZCARD", k(`ready:${queue}`)));
        waiting += Number(await send("ZCARD", k(`delayed:${queue}`)));
      }
      const running = Number(await send("ZCARD", k("running")));
      const failed = Number(await send("ZCARD", k("failed")));
      const counts: Record<JobState, number> = { waiting, running, failed };
      return counts;
    },
    async nextRunAt(names) {
      let next: number | null = null;
      for (const queue of names) {
        for (const set of [`ready:${queue}`, `delayed:${queue}`]) {
          const [id] = strings(await send("ZRANGE", k(set), "0", "0"));
          const job = id === undefined ? null : await read(id);
          if (job !== null) next = Math.min(next ?? job.runAt, job.runAt);
        }
      }
      return next;
    },
    async retryFailed(id, now) {
      let count = 0;
      for (const each of await failedIds(id)) {
        if (!(await removed("failed", each))) continue;
        const job = await read(each);
        if (job === null) continue;
        await toReady({ ...job, state: "waiting", attempts: 0, runAt: now, failedAt: null });
        count += 1;
      }
      return count;
    },
    async flushFailed(id) {
      let count = 0;
      for (const each of await failedIds(id)) {
        if (!(await removed("failed", each))) continue;
        const job = await read(each);
        if (job !== null) await forget(job);
        count += 1;
      }
      return count;
    },
    close() {
      if (own) client.close?.();
      return Promise.resolve();
    },
  };
}
