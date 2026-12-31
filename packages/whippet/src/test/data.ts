/**
 * `testData` (decision 0556): a data object over a new in-memory SQLite database whose tables are created straight
 * from the models, so a test starts empty, fast and isolated, with factories to fill it.
 */
import { defineDatabase } from "../db/index";
import { defineData, type Data, type ModelMap } from "../data/data";
import { createTablesSql } from "../data/schema";
import { DEFAULT_THRESHOLD, problemText } from "../data/checks";
import { runCollecting, type QueryProblem } from "../data/scope";

/**
 * A fresh in-memory database with a table per model. No migrations run: the tables come from the models, as the
 * next `whippet make:migration` would create them.
 *
 * @example
 * ```ts
 * import { testData } from "whippet-lang/test";
 * import { users } from "../app/models";
 * import { userFactory } from "../app/db/factories";
 *
 * test("lists users", async () => {
 *   const db = testData({ users });
 *   await userFactory.createMany(db, 3);
 *   expect(await db.users.count()).toBe(3);
 * });
 * ```
 */
export function testData<const M extends ModelMap>(models: M): Data<M> {
  const database = defineDatabase({ path: ":memory:", migrate: "manual" });
  for (const statement of createTablesSql(Object.values(models), "sqlite")) database.sqlite.run(statement);
  return defineData({ database, models });
}

/**
 * Options of {@link expectNoNPlusOne}.
 *
 * @example
 * ```ts
 * const options: NoNPlusOneOptions = { threshold: 3 };
 * ```
 */
export interface NoNPlusOneOptions {
  /** Runs of one statement shape with different values that count as N+1. Default 5, as in development. */
  readonly threshold?: number;
}

/**
 * Runs `fn` and fails when it ran one query shape again and again with different values (decision 0751): the
 * error names each statement, the relation to load with `with(...)`, and where the app ran it. Requests handled
 * inside `fn` (`app.handle`, `callAction`) are checked one by one. Returns what `fn` returned.
 *
 * @example
 * ```ts
 * import { expectNoNPlusOne, testData } from "whippet-lang/test";
 *
 * test("the users page loads posts at once", async () => {
 *   const db = testData({ users, posts });
 *   await expectNoNPlusOne(async () => {
 *     const people = await db.users.with("posts").all();
 *     return people.map((user) => user.posts.length);
 *   });
 * });
 * ```
 */
export async function expectNoNPlusOne<T>(fn: () => Promise<T> | T, options: NoNPlusOneOptions = {}): Promise<T> {
  const threshold = options.threshold ?? DEFAULT_THRESHOLD;
  if (!Number.isInteger(threshold) || threshold < 2) {
    throw new TypeError("expectNoNPlusOne: threshold is a whole number of 2 or more.");
  }
  const found: QueryProblem[] = [];
  const result = await runCollecting({ threshold, report: (problem) => found.push(problem) }, fn);
  if (found.length > 0) {
    throw new Error(
      `expectNoNPlusOne: ${String(found.length)} query ${found.length === 1 ? "pattern" : "patterns"} ran once per ` +
        `row:\n${found.map((problem) => `- ${problemText(problem)}`).join("\n")}`,
    );
  }
  return result;
}
