/**
 * Trace context through the queue (decision 0728): `enqueue` stores the producer span's `traceparent` with the job,
 * and the run links back to it, with the memory backend and with SQLite, including a table made before the column.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { defineJob } from "../../src/jobs/define";
import { enqueue } from "../../src/jobs/enqueue";
import { memoryBackend } from "../../src/jobs/memory";
import { sqliteBackend } from "../../src/jobs/sqlite";
import { jobsState } from "../../src/jobs/state";
import { runJobs } from "../../src/jobs/worker";
import { setPipeline, withSpan, type FinishedSpan } from "../../src/telemetry/tracer";
import type { QueueBackend } from "../../src/jobs/backend";

let ended: FinishedSpan[] = [];

afterEach(() => {
  setPipeline(null);
  jobsState().backend = memoryBackend();
});

const OLD_TABLE = `CREATE TABLE whippet_jobs (id TEXT PRIMARY KEY, name TEXT NOT NULL, queue TEXT NOT NULL,
  payload TEXT NOT NULL, priority INTEGER NOT NULL, attempts INTEGER NOT NULL, max_attempts INTEGER NOT NULL,
  run_at INTEGER NOT NULL, state TEXT NOT NULL, locked_until INTEGER, locked_by TEXT, key TEXT UNIQUE, error TEXT,
  created_at INTEGER NOT NULL, failed_at INTEGER)`;

const backends: [string, () => QueueBackend][] = [
  ["memory", () => memoryBackend()],
  [
    "sqlite with an older table",
    () => {
      const db = new Database(":memory:");
      db.run(OLD_TABLE);
      return sqliteBackend({ path: db });
    },
  ],
];

describe.each(backends)("%s", (_name, make) => {
  test("the run is a new trace linked to the span that queued it", async () => {
    ended = [];
    setPipeline({ sampleRate: 1, onEnd: (span) => ended.push(span) });
    jobsState().backend = make();
    const ran: unknown[] = [];
    const job = defineJob({
      name: "telemetry:welcome",
      run: (payload) => {
        ran.push(payload);
      },
    });
    await withSpan("POST /signup", {}, () => enqueue(job, { userId: 1 }));
    expect(await runJobs()).toEqual({ done: 1, retried: 0, failed: 0 });
    expect(ran).toEqual([{ userId: 1 }]);
    const send = ended.find((span) => span.name === "send default");
    const request = ended.find((span) => span.name === "POST /signup");
    const run = ended.find((span) => span.name === "process default");
    expect(send?.parentSpanId).toBe(request?.spanId ?? "missing");
    expect(run?.parentSpanId).toBeNull();
    expect(run?.links[0]?.context).toMatchObject({ traceId: send?.traceId, spanId: send?.spanId, sampled: true });
    expect(run?.attributes).toMatchObject({ "whippet.job.name": "telemetry:welcome", "whippet.job.outcome": "done" });
  });
});

test("a job that throws records the exception on its run", async () => {
  ended = [];
  setPipeline({ sampleRate: 1, onEnd: (span) => ended.push(span) });
  const job = defineJob({
    name: "telemetry:failing",
    retries: 0,
    run: () => {
      throw new Error("mail server down");
    },
  });
  await enqueue(job, {});
  expect(await runJobs()).toEqual({ done: 0, retried: 0, failed: 1 });
  const run = ended.find((span) => span.name === "process default");
  expect(run?.status.code).toBe(2);
  expect(run?.events.map((event) => event.name)).toContain("exception");
});
