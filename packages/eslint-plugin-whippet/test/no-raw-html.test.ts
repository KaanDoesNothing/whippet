import { rules } from "../src";
import { whipTester } from "./rule-tester";

whipTester().run("no-raw-html", rules["no-raw-html"], {
  valid: [
    "article\n  // Sanitized by renderMarkdown, which allows a fixed list of tags.\n  @html renderMarkdown(post.body)",
    "@html icon // A fixed SVG from our own assets.",
    "p {body}",
  ],
  invalid: [
    { code: "@html post.body", errors: [{ messageId: "unexplained", line: 1, column: 1, endColumn: 16 }] },
    {
      code: "// eslint-disable-next-line no-console\n@html post.body",
      errors: [{ messageId: "unexplained", line: 2 }],
    },
    { code: "// Unrelated.\n\n@html post.body", errors: [{ messageId: "unexplained", line: 3 }] },
  ],
});
