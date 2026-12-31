/**
 * The memory backend (decision 0571): jobs in a `Map`, for development and tests. Nothing survives a restart and
 * other processes cannot see the queue.
 */
import { byTurn, LEASE_EXPIRED, type JobRecord, type JobState, type QueueBackend } from "./backend";

/**
 * A backend that keeps jobs in this process's memory.
 *
 * @example
 * ```ts
 * import { memoryBackend } from "whippet-lang/jobs";
 * const backend = memoryBackend();
 * ```
 */
export function memoryBackend(): QueueBackend {
  const jobs = new Map<string, JobRecord>();
  const held = (id: string, worker: string): JobRecord | undefined => {
    const job = jobs.get(id);
    return job?.state === "running" && job.lockedBy === worker ? job : undefined;
  };
  const sweep = (now: number): void => {
    for (const job of jobs.values()) {
      if (job.state !== "running" || (job.lockedUntil ?? 0) > now) continue;
      const done = job.attempts >= job.maxAttempts;
      jobs.set(job.id, {
        ...job,
        state: done ? "failed" : "waiting",
        lockedBy: null,
        lockedUntil: null,
        error: LEASE_EXPIRED,
        failedAt: done ? now : null,
      });
    }
  };
  const failedIds = (id: string | null): string[] =>
    [...jobs.values()].filter((job) => job.state === "failed" && (id === null || job.id === id)).map((job) => job.id);
  return {
    name: "memory",
    add(job, now) {
      if (job.key !== null) {
        for (const existing of jobs.values()) {
          if (existing.key === job.key) return Promise.resolve({ id: existing.id, created: false });
        }
      }
      const id = crypto.randomUUID();
      jobs.set(id, {
        ...job,
        id,
        attempts: 0,
        state: "waiting",
        lockedUntil: null,
        lockedBy: null,
        error: null,
        createdAt: now,
        failedAt: null,
      });
      return Promise.resolve({ id, created: true });
    },
    reserve(queues, now, lease, worker) {
      sweep(now);
      const next = [...jobs.values()]
        .filter((job) => job.state === "waiting" && job.runAt <= now && queues.includes(job.queue))
        .sort(byTurn)[0];
      if (next === undefined) return Promise.resolve(null);
      const leased: JobRecord = {
        ...next,
        state: "running",
        attempts: next.attempts + 1,
        lockedBy: worker,
        lockedUntil: now + lease,
      };
      jobs.set(next.id, leased);
      return Promise.resolve(leased);
    },
    complete(id, worker) {
      if (held(id, worker)) jobs.delete(id);
      return Promise.resolve();
    },
    release(id, worker, runAt, error) {
      const job = held(id, worker);
      if (job) jobs.set(id, { ...job, state: "waiting", runAt, error, lockedBy: null, lockedUntil: null });
      return Promise.resolve();
    },
    fail(id, worker, error, now) {
      const job = held(id, worker);
      if (job) jobs.set(id, { ...job, state: "failed", error, failedAt: now, lockedBy: null, lockedUntil: null });
      return Promise.resolve();
    },
    list(state, limit) {
      const found = [...jobs.values()].filter((job) => job.state === state);
      found.sort(state === "failed" ? (a, b) => (b.failedAt ?? 0) - (a.failedAt ?? 0) : byTurn);
      return Promise.resolve(found.slice(0, limit));
    },
    counts() {
      const counts: Record<JobState, number> = { waiting: 0, running: 0, failed: 0 };
      for (const job of jobs.values()) counts[job.state] += 1;
      return Promise.resolve(counts);
    },
    nextRunAt(queues) {
      let next: number | null = null;
      for (const job of jobs.values()) {
        if (job.state === "waiting" && queues.includes(job.queue)) next = Math.min(next ?? job.runAt, job.runAt);
      }
      return Promise.resolve(next);
    },
    retryFailed(id, now) {
      const ids = failedIds(id);
      for (const each of ids) {
        const job = jobs.get(each);
        if (job) jobs.set(each, { ...job, state: "waiting", attempts: 0, runAt: now, failedAt: null });
      }
      return Promise.resolve(ids.length);
    },
    flushFailed(id) {
      const ids = failedIds(id);
      for (const each of ids) jobs.delete(each);
      return Promise.resolve(ids.length);
    },
    close() {
      return Promise.resolve();
    },
  };
}
