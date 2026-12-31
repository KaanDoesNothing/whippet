/**
 * The Jobs tab of the DevTools (decision 0579), registered by the engine under `whippet dev` only: counts, the
 * waiting, running and failed jobs, and the events emitted lately. Failed jobs can be retried or deleted from it.
 */
import { registerDevtoolsSection } from "../devtools/sections";
import type { JobRecord } from "./backend";
import { jobsNow } from "./enqueue";
import { jobsState } from "./state";

/** How many jobs of each state the tab lists. */
const SHOWN = 50;

const row = (job: JobRecord) => ({
  id: job.id,
  name: job.name,
  queue: job.queue,
  attempts: job.attempts,
  maxAttempts: job.maxAttempts,
  runAt: job.runAt,
  priority: job.priority,
  error: job.error,
  failedAt: job.failedAt,
});

/**
 * Registers the `jobs` section.
 *
 * @example
 * ```ts
 * registerJobsSection();
 * ```
 */
export function registerJobsSection(): void {
  registerDevtoolsSection("jobs", {
    async data() {
      const { backend, events } = jobsState();
      const [counts, waiting, running, failed] = await Promise.all([
        backend.counts(),
        backend.list("waiting", SHOWN),
        backend.list("running", SHOWN),
        backend.list("failed", SHOWN),
      ]);
      return {
        backend: backend.name,
        counts,
        waiting: waiting.map(row),
        running: running.map(row),
        failed: failed.map(row),
        events: [...events].reverse(),
      };
    },
    async act(message) {
      const { backend } = jobsState();
      const id = typeof message.id === "string" ? message.id : null;
      if (message.action === "retry") return { count: await backend.retryFailed(id, jobsNow()) };
      if (message.action === "flush") return { count: await backend.flushFailed(id) };
      throw new TypeError('Send { section: "jobs", action: "retry" | "flush", id? }.');
    },
  });
}
