/** The `listen` line (decision 0420) keeps its place and is printed like a guard. */
import { describe, expect, test } from "bun:test";
import { format } from "./helpers";

describe("listen", () => {
  test("prints one space after the keyword and keeps the expression", async () => {
    const source = '@server\n  guard   ctx\n  listen    ["a",   "b"]\n  state n = 0\n\np {n}\n';
    expect(await format(source)).toBe('@server\n  guard ctx\n  listen ["a", "b"]\n  state n = 0\n\np {n}\n');
  });
});
