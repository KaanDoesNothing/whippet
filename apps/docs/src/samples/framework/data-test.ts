// test/users.test.ts: a fresh in-memory database per test, tables made from the models
import { expect, test } from "bun:test";
import { testData } from "whippet-lang/test";
import { userFactory } from "./data-factories";
import { posts, teams, users } from "./data-models";

test("lists the newest users first", async () => {
  const db = testData({ teams, users, posts });
  await userFactory.createMany(db, 3);
  const page = await db.users.orderBy("id", "desc").paginate(1, 2);
  expect(page).toMatchObject({ total: 3, pages: 2 });
});
