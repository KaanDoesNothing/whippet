import { rules } from "../src";
import { whipTester } from "./rule-tester";

whipTester().run("require-guard", rules["require-guard"], {
  valid: [
    '@server\n  guard requireUser(ctx)\n  state page = 1\n  action next()\n    page++\n\nbutton(type="button" on:click={next()}) {page}',
    "@server\n  load stats = getStats()\n\np {stats}",
  ],
  invalid: [
    {
      code: "@server\n  state page = 1\n  action next()\n    page++\n  action reset()\n    page = 1\n\np {page}",
      errors: [
        { messageId: "missing", data: { name: "next" }, line: 3, column: 10, endColumn: 14 },
        { messageId: "missing", data: { name: "reset" }, line: 5 },
      ],
    },
  ],
});
