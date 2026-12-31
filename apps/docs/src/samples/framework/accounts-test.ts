// test/accounts.test.ts
import { expect, test } from "bun:test";
import { accountsSettled } from "whippet-lang/accounts";
import { mailer } from "whippet-lang/email";
import { createTestApp } from "whippet-lang/test";

test("the reset link arrives in the outbox", async () => {
  const app = await createTestApp({ root: import.meta.dir + "/.." });
  await app.fetch("/auth/forgot-password", {
    method: "POST",
    headers: { origin: "http://localhost" },
    body: new URLSearchParams({ email: "ada@example.com" }),
  });
  // Emails go out after the response, so its timing tells nothing; wait for them in tests.
  await accountsSettled();
  expect(mailer().outbox?.last("ada@example.com")?.message.subject).toBe("Reset your password");
});
