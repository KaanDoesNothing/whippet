/**
 * Metrics of a group of workers (decision 0727). A scrape reaches one worker; that worker asks the supervisor over
 * the IPC channel, the supervisor asks every worker for its metrics, and the answers go back to the asking worker,
 * which writes them all with a `worker` label. A worker that does not answer within the timeout is left out.
 *
 * Messages: worker → supervisor `metrics-request`; supervisor → each worker `metrics-collect`; worker → supervisor
 * `metrics-snapshot`; supervisor → asking worker `metrics-result`.
 */
import { collectMetrics, type MetricSnapshot } from "./metrics";
import type { WorkerMetrics } from "./endpoint";

/**
 * Something messages can be sent to: a worker process, or the supervisor seen from a worker.
 *
 * @example
 * ```ts
 * const target: MessageTarget = { send: (message) => child.send(message) };
 * ```
 */
export interface MessageTarget {
  send(message: unknown): void;
}

const field = (message: unknown, name: string): unknown =>
  typeof message === "object" && message !== null ? Reflect.get(message, name) : undefined;

/**
 * The supervisor's side: `handle` returns `true` for a metrics message it took care of.
 *
 * @example
 * ```ts
 * const relay = supervisorRelay(() => slots.flatMap((slot, index) => (slot.current ? [{ index, target: slot.current }] : [])));
 * const child = spawn(env, (message) => relay.handle(child, message) || otherMessage(message));
 * ```
 */
export function supervisorRelay(
  workers: () => readonly { readonly index: number; readonly target: MessageTarget }[],
  timeout = 2000,
): { handle(from: MessageTarget, message: unknown): boolean } {
  const pending = new Map<
    string,
    {
      readonly asker: MessageTarget;
      readonly results: WorkerMetrics[];
      expected: number;
      readonly timer: ReturnType<typeof setTimeout>;
    }
  >();
  const finish = (id: string): void => {
    const entry = pending.get(id);
    if (entry === undefined) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    const sorted = [...entry.results].sort((a, b) => Number(a.worker) - Number(b.worker));
    try {
      entry.asker.send({ type: "metrics-result", id, workers: sorted });
    } catch {
      // The asking worker went away.
    }
  };
  return {
    handle(from, message) {
      const type = field(message, "type");
      const id = field(message, "id");
      if (typeof id !== "string") return false;
      if (type === "metrics-request") {
        const targets = workers();
        const timer = setTimeout(() => {
          finish(id);
        }, timeout);
        pending.set(id, { asker: from, results: [], expected: targets.length, timer });
        for (const { index, target } of targets) {
          try {
            target.send({ type: "metrics-collect", id, worker: String(index) });
          } catch {
            const entry = pending.get(id);
            if (entry !== undefined) entry.expected -= 1;
          }
        }
        if ((pending.get(id)?.expected ?? 0) <= 0) finish(id);
        return true;
      }
      if (type === "metrics-snapshot") {
        const entry = pending.get(id);
        const worker = field(message, "worker");
        const metrics = field(message, "metrics");
        if (entry !== undefined && typeof worker === "string" && Array.isArray(metrics)) {
          // Sent by a worker of this group with the shape `collectMetrics` produced.
          entry.results.push({ worker, metrics: metrics as MetricSnapshot[] });
          if (entry.results.length >= entry.expected) finish(id);
        }
        return true;
      }
      return false;
    },
  };
}

/**
 * A worker's side: `ask` gets the group's metrics through the supervisor; `handle` answers its messages and returns
 * `true` for a metrics message.
 *
 * @example
 * ```ts
 * const relay = workerRelay(process);
 * process.on("message", (message) => relay.handle(message));
 * setMetricsRelay(relay.ask);
 * ```
 */
export function workerRelay(
  supervisor: MessageTarget,
  timeout = 3000,
): { readonly ask: () => Promise<readonly WorkerMetrics[]>; readonly handle: (message: unknown) => boolean } {
  const waiting = new Map<string, (workers: readonly WorkerMetrics[]) => void>();
  return {
    ask: () => {
      const id = crypto.randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new Error("The supervisor did not answer."));
        }, timeout);
        waiting.set(id, (workers) => {
          clearTimeout(timer);
          resolve(workers);
        });
        supervisor.send({ type: "metrics-request", id });
      });
    },
    handle: (message) => {
      const type = field(message, "type");
      const id = field(message, "id");
      if (typeof id !== "string") return false;
      if (type === "metrics-collect") {
        const worker = field(message, "worker");
        void collectMetrics().then((metrics) => {
          supervisor.send({ type: "metrics-snapshot", id, worker: typeof worker === "string" ? worker : "?", metrics });
        });
        return true;
      }
      if (type === "metrics-result") {
        const workers = field(message, "workers");
        const done = waiting.get(id);
        waiting.delete(id);
        // Built by the supervisor from the snapshots of its workers.
        done?.(Array.isArray(workers) ? (workers as WorkerMetrics[]) : []);
        return true;
      }
      return false;
    },
  };
}
