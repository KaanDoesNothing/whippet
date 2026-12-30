import { describe, expect, test } from "bun:test";
import { rules } from "../src";
import { isSensitiveName } from "../src/rules/sensitive-names";
import { whipTester } from "./rule-tester";

describe("isSensitiveName", () => {
  test("matches whole words in any case style", () => {
    for (const name of ["password", "resetToken", "API_KEY", "apiKey", "clientSecret", "sessionId", "otp"]) {
      expect(isSensitiveName(name)).toBe(true);
    }
    for (const name of ["title", "passage", "tokenizer", "keyboard", "spinner", "secretary"]) {
      expect(isSensitiveName(name)).toBe(false);
    }
  });
});

whipTester().run("no-sensitive-state", rules["no-sensitive-state"], {
  valid: [
    "@server\n  state page = 1\n\np {page}",
    // Props of a static component never leave the server.
    "@props\n  apiKey: string\n\np Hi",
    "@client\n  state open = false\n\np {open}",
  ],
  invalid: [
    {
      code: '@server\n  state password: t.String() = ""\n\np Hi',
      errors: [{ messageId: "state", data: { name: "password" }, line: 2, column: 9, endColumn: 17 }],
    },
    {
      code: '@client\n  state resetToken = ""\n\np Hi',
      errors: [{ messageId: "state", data: { name: "resetToken" } }],
    },
    {
      code: "@props\n  apiKey: string\n\n@server\n  state page = 1\n\np {page}",
      errors: [{ messageId: "prop", data: { name: "apiKey" }, line: 2, column: 3 }],
    },
  ],
});
