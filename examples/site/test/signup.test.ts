/**
 * The sign-up confirmation email and its feature flag (decisions 0546 and 0547): the section and the server route
 * exist only while `signup` is on, and the email lands in the test outbox with inlined styles and a text version.
 */
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { mailer, renderEmail } from "whippet-lang/email";
import { setFlag } from "whippet-lang/flags";
import { createTestApp, runJobs } from "whippet-lang/test";
import ConfirmSignup from "../app/emails/ConfirmSignup.whip";

const root = join(import.meta.dir, "..");

afterEach(async () => {
  await setFlag("signup", null);
});

test("the sign-up section and route follow the flag, and the email reaches the outbox", async () => {
  const app = await createTestApp({ root });
  expect((await app.page("/")).has("#signup-title")).toBe(false);
  const form = () =>
    app.fetch("/api/signup", {
      method: "POST",
      headers: { origin: "http://localhost" },
      body: new URLSearchParams({ name: "Ada", email: "ada@example.com" }),
    });
  expect((await form()).status).toBe(404);

  await setFlag("signup", true);
  expect((await app.page("/")).text("#signup-title")).toBe("Sign up");
  const answer = await form();
  expect(answer.status).toBe(303);
  expect(answer.headers.get("location")).toBe("/?signup=sent");
  // The listener queued the email as a job; a double submit queues no second one (its idempotency key).
  expect(mailer().outbox?.last("ada@example.com")).toBeUndefined();
  await form();
  expect(await runJobs()).toEqual({ done: 1, retried: 0, failed: 0 });
  const sent = mailer().outbox?.last("ada@example.com")?.message;
  expect(sent?.subject).toBe("Confirm your address");
  expect(sent?.html).toContain('style="background: #0f766e');
  expect(sent?.text).toMatch(/Confirm my address\s\(http:\/\/localhost\/\?confirmed=[\w-]+\)/);
});

test("the template renders on its own, as the DevTools preview shows it", async () => {
  const email = await renderEmail(ConfirmSignup, { name: "Ada", link: "https://example.com/c" });
  expect(email.subject).toBe("Confirm your address");
  expect(email.text).toContain("Hi Ada,");
  expect(email.html).toContain("One click and your account is ready.");
});
