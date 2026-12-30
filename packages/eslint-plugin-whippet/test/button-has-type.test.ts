import { rules } from "../src";
import { whipTester } from "./rule-tester";

whipTester().run("button-has-type", rules["button-has-type"], {
  valid: ['button(type="button") Go', "button(type={kind}) Go", "button({...attrs}) Go", "a Go"],
  invalid: [
    {
      code: "button.primary(disabled) Save",
      errors: [
        {
          messageId: "missing",
          line: 1,
          column: 1,
          endColumn: 15,
          suggestions: [
            { messageId: "addButton", output: 'button.primary(type="button" disabled) Save' },
            { messageId: "addSubmit", output: 'button.primary(type="submit" disabled) Save' },
          ],
        },
      ],
    },
    {
      code: "button Go",
      errors: [
        {
          messageId: "missing",
          suggestions: [
            { messageId: "addButton", output: 'button(type="button") Go' },
            { messageId: "addSubmit", output: 'button(type="submit") Go' },
          ],
        },
      ],
    },
  ],
});
