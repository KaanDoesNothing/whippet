// test/signup.test.ts
import { expect, test } from "bun:test";
import { mailer } from "whippet-lang/email";
import { createTestApp } from "whippet-lang/test";

test("signing up sends the welcome email", async () => {
  const app = await createTestApp({ root: `${import.meta.dir}/..` });
  await app.fetch("/api/signup", { method: "POST", headers: { origin: "http://localhost" } });
  // Under `bun test`, messages go to the outbox and are never delivered.
  const email = mailer().outbox?.last("ada@example.com")?.message;
  expect(email?.subject).toBe("Welcome, Ada");
  expect(email?.text).toContain("Confirm my address");
});
