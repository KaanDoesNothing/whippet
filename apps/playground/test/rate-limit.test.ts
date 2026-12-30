import { expect, test } from "bun:test";
import { createLimiter } from "../app/rate-limit";

test("a key may burst up to the capacity, then waits for the bucket to refill", () => {
  let now = 0;
  const take = createLimiter({ capacity: 3, perSecond: 2, now: () => now });
  expect([take("a"), take("a"), take("a"), take("a")]).toEqual([true, true, true, false]);
  // Another key has its own bucket.
  expect(take("b")).toBe(true);
  now = 500; // half a second: one token back
  expect([take("a"), take("a")]).toEqual([true, false]);
});

test("forgets the least recently used key when it holds too many", () => {
  const take = createLimiter({ capacity: 1, perSecond: 0, maxKeys: 2, now: () => 0 });
  expect([take("a"), take("b"), take("c")]).toEqual([true, true, true]);
  // "a" was forgotten, so it starts with a full bucket again; "c" was not.
  expect([take("a"), take("c")]).toEqual([true, false]);
});
