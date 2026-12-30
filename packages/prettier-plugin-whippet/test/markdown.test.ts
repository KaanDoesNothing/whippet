/**
 * `@markdown` blocks are printed verbatim (decision 0162): Markdown gives indentation and spacing a meaning.
 */
import { describe, expect, test } from "bun:test";
import { expectSameMeaning, format } from "./helpers";

describe("@markdown", () => {
  test("keeps every line and blank line as written and drops trailing spaces", async () => {
    const input =
      "section\n  @markdown   \n    # Hi { name }  \n\n\n    - a\n       - odd   indent  {x+1}\n    // text, not a comment\n\n  p   after\n";
    const expected =
      "section\n  @markdown\n    # Hi { name }\n\n\n    - a\n       - odd   indent  {x+1}\n    // text, not a comment\n\n  p   after\n";
    const once = await format(input);
    expect(once).toBe(expected);
    expect(await format(once)).toBe(once);
    await expectSameMeaning(input, once);
  });
});
