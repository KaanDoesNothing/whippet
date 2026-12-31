/** A slow Postgres query for the cancellation tests, through the data layer, when WHIPPET_TEST_POSTGRES_URL is set. */
import { defineData } from "../../src/data/index";
import { events } from "./probe";

/** The Postgres database the tests may use, or `""`. */
export const postgresUrl = Bun.env.WHIPPET_TEST_POSTGRES_URL ?? "";

/** The data object, connected on first query. */
export const db = postgresUrl === "" ? null : defineData({ url: postgresUrl, models: {} });

/** Runs `SELECT pg_sleep(5)` with `signal`, recording how it ended in the probe's events. */
export async function sleepQuery(signal: AbortSignal): Promise<string> {
  if (db === null) return "no database";
  events.push("start query");
  try {
    await db.withSignal(signal).sql`SELECT pg_sleep(5)`;
    events.push("done query");
    return "slept";
  } catch (error) {
    events.push(`abort query: ${error instanceof Error ? `${error.name} ${error.message}` : String(error)}`);
    throw error;
  }
}
