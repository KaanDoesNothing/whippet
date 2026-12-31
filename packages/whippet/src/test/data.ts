/**
 * `testData` (decision 0556): a data object over a new in-memory SQLite database whose tables are created straight
 * from the models, so a test starts empty, fast and isolated, with factories to fill it.
 */
import { defineDatabase } from "../db/index";
import { defineData, type Data, type ModelMap } from "../data/data";
import { createTablesSql } from "../data/schema";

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
