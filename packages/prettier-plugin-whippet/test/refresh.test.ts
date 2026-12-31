/** The `refresh every` line (decision 0535) keeps its place and the author's unit, with its spacing normalized. */
import { describe, expect, test } from "bun:test";
import { format } from "./helpers";

describe("refresh", () => {
  test("prints one space between the words and keeps the unit as written", async () => {
    const source = "@server\n  refresh   every    120s\n  state n = 0\n\np {n}\n";
    expect(await format(source)).toBe("@server\n  refresh every 120s\n  state n = 0\n\np {n}\n");
  });
});
