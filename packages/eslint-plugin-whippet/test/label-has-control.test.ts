import { rules } from "../src";
import { whipTester } from "./rule-tester";

whipTester().run("label-has-control", rules["label-has-control"], {
  valid: [
    'label\n  | Email\n  input(name="email")',
    'label(for="email") Email',
    'label\n  span\n    select(name="role")',
    'label\n  @if wide\n    textarea(name="x")',
    'label\n  Field(name="x")',
    "label\n  @children",
    "label({...attrs}) Email",
  ],
  invalid: [
    { code: "label Email", errors: [{ messageId: "missing", line: 1, column: 1 }] },
    { code: "label.check\n  span Email", errors: [{ messageId: "missing", endColumn: 12 }] },
  ],
});
