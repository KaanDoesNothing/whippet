// test/greeting.test.ts: a component is a module with a `render` function; no server, no browser.
import { expect, test } from "bun:test";
import Greeting from "../app/components/Greeting.whip";

test("greets by name and escapes it", async () => {
  const html = await Greeting.render({ name: "<Ada>" }, {});
  expect(html).toBe('<p class="greeting">Hello, &lt;Ada&gt;!</p>');
});

test("marks admins", async () => {
  expect(await Greeting.render({ name: "Ada", admin: true }, {})).toContain("<strong> (admin)</strong>");
});
