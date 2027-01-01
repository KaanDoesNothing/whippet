import { rules } from "../src";
import { whipTester } from "./rule-tester";

whipTester().run("no-unused-state", rules["no-unused-state"], {
  valid: [
    '@server\n  state page = 1\n  load rows = list(page)\n  action next()\n    page++\n\np {rows}\nbutton(type="button" on:click={next()}) Next',
    '@server\n  state q: t.String() = ""\n\ninput(bind:value={q})',
    "@client\n  state open = false\n\np(show={open})",
  ],
  invalid: [
    {
      code: '@server\n  state page = 1\n  action next()\n    page = 2\n\nbutton(type="button" on:click={next()}) Next',
      errors: [{ messageId: "state", data: { name: "page" }, line: 2, column: 9 }],
    },
    {
      code: "@server\n  load stats = getStats()\n\np Hi",
      errors: [{ messageId: "load", data: { name: "stats" } }],
    },
    {
      code: "@server\n  action again(n: t.Integer())\n    if (n > 0) again(n - 1)\n\np Hi",
      errors: [{ messageId: "action", data: { name: "again" }, line: 2, column: 10 }],
    },
  ],
});

// Decision 0161: the router passes a page's `title` load to its layouts as `page.title`.
whipTester().run("no-unused-state (router-read loads)", rules["no-unused-state"], {
  valid: [
    { code: '@route\n  load title = "Home"\n\np Hello\n', filename: "app/pages/index.whip" },
    // Decision 0214: `description` and `image` become head tags.
    {
      code: '@route\n  load description = "D"\n  load image = "/a.png"\n\np Hello\n',
      filename: "app/pages/index.whip",
    },
    // Decision 0922: `locales` says which languages the page exists in.
    { code: '@route\n  load locales = ["en"]\n\np Hello\n', filename: "app/pages/index.whip" },
  ],
  invalid: [
    {
      code: '@route\n  load title = "Home"\n\np Hello\n',
      filename: "app/components/Card.whip",
      errors: [{ messageId: "load" }],
    },
  ],
});
