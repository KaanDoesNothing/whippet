// test/greeting.test.ts: one component on its own; no server, no browser.
import { expect, test } from "bun:test";
import { renderComponent } from "whippet-lang/test";
import Greeting from "../app/components/Greeting.whip";

test("greets by name and escapes it", async () => {
  const view = await renderComponent(Greeting, { name: "<Ada>" });
  expect(view.text("p.greeting")).toBe("Hello, <Ada>!");
  expect(view.html).toContain("&lt;Ada&gt;");
});

test("marks admins", async () => {
  const view = await renderComponent(Greeting, { name: "Ada", admin: true });
  expect(view.get("strong").text).toBe("(admin)");
});
