import { rules } from "../src";
import { whipTester } from "./rule-tester";

const LAYOUT = "app/pages/_layout.whip";

whipTester().run("require-head", rules["require-head"], {
  valid: [
    { code: "@doctype\nhtml\n  head\n    @whippetHead\n  body\n    @children", filename: LAYOUT },
    { code: "html\n  head\n    title Docs\n    @whippetHead\n  body\n    @children", filename: LAYOUT },
    { code: "p No document here", filename: LAYOUT },
    // A document rendered by hand, without live or client parts, may write its own head.
    { code: "@doctype\nhtml\n  head\n    title Log in\n  body\n    p Hi", filename: "views/Login.whip" },
  ],
  invalid: [
    {
      code: "@doctype\nhtml\n  head\n    title Docs\n  body\n    @children",
      filename: LAYOUT,
      errors: [{ messageId: "missing", line: 3, column: 3, endColumn: 7 }],
    },
    {
      code: "@client\n  state open = false\n\nhtml\n  head\n    title Menu\n  body\n    p {open}",
      filename: "views/Menu.whip",
      errors: [{ messageId: "missing", line: 5, column: 3 }],
    },
  ],
});
