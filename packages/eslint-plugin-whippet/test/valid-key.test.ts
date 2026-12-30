import { rules } from "../src";
import { whipTester } from "./rule-tester";

whipTester().run("valid-key", rules["valid-key"], {
  valid: [
    "@for item, i in items key item.id\n  p {i}",
    "@for item in items key item.id\n  p {item.name}",
    "@for item, i in items key item.i\n  p {i}",
    "@for item, i in items key { i: item.id }.i\n  p {i}",
    "@for item, i in items\n  p {i}",
  ],
  invalid: [
    {
      code: "@for item, i in items key i\n  p {item}",
      errors: [{ messageId: "indexKey", data: { name: "i" }, line: 1, column: 27 }],
    },
    {
      code: "@for item, index in items key `${item.kind}-${index}`\n  p {item}",
      errors: [{ messageId: "indexKey", data: { name: "index" }, line: 1, column: 47, endColumn: 52 }],
    },
  ],
});
