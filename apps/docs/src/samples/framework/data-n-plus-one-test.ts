// test/users.test.ts: fail the test when a code path runs a query per row
import { expect, test } from "bun:test";
import { expectNoNPlusOne, testData } from "whippet-lang/test";
import { userFactory } from "./data-factories";
import { posts, teams, users } from "./data-models";

test("the user list loads posts at once", async () => {
  const db = testData({ teams, users, posts });
  await userFactory.createMany(db, 6);
  const people = await expectNoNPlusOne(() => db.users.with("posts").all());
  expect(people).toHaveLength(6);
});
