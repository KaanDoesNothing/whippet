/**
 * Serves the tracker for tests on a free port, the way `whippet dev` builds it (`createApp`), with its own SQLite
 * file in a temporary folder, seeded with the demo team.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const folder = mkdtempSync(join(tmpdir(), "whippet-tracker-"));
// Read by app/db.ts and app/stats.ts when they load, so set before anything imports them.
Bun.env.TRACKER_DATABASE_PATH = join(folder, "tracker.sqlite");
Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
Bun.env.STATS_DELAY_MS ??= "300";

const root = join(import.meta.dir, "..");

/** The running tracker. */
export interface TrackerServer {
  readonly url: string;
  /** Runs the queued jobs: the notification emails. */
  runJobs(): Promise<unknown>;
  stop(): Promise<void>;
}

/**
 * Starts the tracker with the demo data of app/db/seed.ts.
 *
 * @example
 * ```ts
 * const server = await startTracker();
 * await fetch(`${server.url}login`);
 * ```
 */
export async function startTracker(): Promise<TrackerServer> {
  const { createApp } = await import("whippet-lang/app");
  const { loadConfig } = await import("whippet-lang/config");
  const { runJobs } = await import("whippet-lang/test");
  // The config imports app/db.ts first, so the database resolves its paths against the project.
  const app = await createApp(await loadConfig(root), { root, dev: true });
  const { default: db } = await import("../app/db");
  const { default: seed } = await import("../app/db/seed");
  // With a Postgres DATABASE_URL (a database the test may empty), the models' tables start empty and migrated;
  // the accounts and sessions tables are the stores' own, and the seeder reuses the demo accounts in them.
  if (db.dialect === "postgres") await db.fresh();
  await seed(db);
  app.listen({ port: 0, hostname: "127.0.0.1" });
  return {
    url: `http://127.0.0.1:${String(app.server?.port ?? 0)}/`,
    runJobs: () => runJobs(),
    async stop() {
      await app.stop(true);
      // Windows may hold the SQLite file a moment after the server stops; the temp folder is cleaned up later.
      try {
        rmSync(folder, { recursive: true, force: true });
      } catch {
        // Left for the system to clean up.
      }
    },
  };
}
