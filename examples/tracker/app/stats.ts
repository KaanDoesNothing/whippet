/**
 * The dashboard's numbers. The quick counts are awaited; the aggregates are deferred and streamed in when ready.
 * Each takes the request's signal, so a visitor who leaves stops the queries (SQLite checks before each statement).
 * `STATS_DELAY_MS` stands in for the slow queries of a big instance; the tests use it to see the page stream.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { sql } from "whippet-lang/data";
import db from "./db";

/** The pause before each slow aggregate, in milliseconds. */
const delay = (): number => Number(Bun.env.STATS_DELAY_MS ?? "400");

export interface QuickStats {
  readonly open: number;
  readonly assigned: number;
}

export async function quickStats(teamIds: readonly number[], userId: string, signal: AbortSignal): Promise<QuickStats> {
  if (teamIds.length === 0) return { open: 0, assigned: 0 };
  const data = db.withSignal(signal);
  const [open, assigned] = await Promise.all([
    data.issues.where({ teamId: [...teamIds], status: "open" }).count(),
    data.issues.where({ teamId: [...teamIds], status: "open", assigneeId: userId }).count(),
  ]);
  return { open, assigned };
}

export interface CountRow {
  readonly label: string;
  readonly count: number;
}

/** Open issues per project, most first. */
export async function openByProject(teamIds: readonly number[], signal: AbortSignal): Promise<CountRow[]> {
  await sleep(delay(), undefined, { signal });
  if (teamIds.length === 0) return [];
  const rows = await db.withSignal(signal).sql<{ label: string; count: number | string }>`
    SELECT p."key" || ' · ' || p."name" AS label, COUNT(i."id") AS count
    FROM "projects" p JOIN "issues" i ON i."projectId" = p."id" AND i."status" = 'open'
    WHERE p."teamId" IN ${[...teamIds]}
    GROUP BY p."id", p."key", p."name"
    ORDER BY count DESC, label`;
  return rows.map((row) => ({ label: row.label, count: Number(row.count) }));
}

/** Open issues per priority, and issues closed in the last seven days. */
export async function priorities(
  teamIds: readonly number[],
  signal: AbortSignal,
): Promise<{ rows: CountRow[]; closedWeek: number }> {
  await sleep(delay() * 1.5, undefined, { signal });
  if (teamIds.length === 0) return { rows: [], closedWeek: 0 };
  const data = db.withSignal(signal);
  const rows = await data.sql<{ label: string; count: number | string }>`
    SELECT "priority" AS label, COUNT(*) AS count FROM "issues"
    WHERE "teamId" IN ${[...teamIds]} AND "status" = 'open' GROUP BY "priority"`;
  const order = ["high", "medium", "low"];
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const closedWeek = await data.issues
    .where({ teamId: [...teamIds], status: "closed" })
    .where(sql`"closedAt" >= ${weekAgo}`)
    .count();
  return {
    rows: rows
      .map((row) => ({ label: row.label, count: Number(row.count) }))
      .sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label)),
    closedWeek,
  };
}

/** Who commented most in the last 30 days. */
export async function activePeople(teamIds: readonly number[], signal: AbortSignal): Promise<CountRow[]> {
  await sleep(delay() * 2, undefined, { signal });
  if (teamIds.length === 0) return [];
  const since = new Date(Date.now() - 30 * 86_400_000);
  const rows = await db.withSignal(signal).sql<{ label: string; count: number | string }>`
    SELECT pe."name" AS label, COUNT(c."id") AS count
    FROM "comments" c
    JOIN "issues" i ON i."id" = c."issueId"
    JOIN "people" pe ON pe."id" = c."authorId"
    WHERE i."teamId" IN ${[...teamIds]} AND c."createdAt" >= ${since}
    GROUP BY pe."id", pe."name"
    ORDER BY count DESC, label
    LIMIT 5`;
  return rows.map((row) => ({ label: row.label, count: Number(row.count) }));
}
