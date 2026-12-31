import { describe, expect, test } from "bun:test";
import { DIAGNOSTIC_CODES } from "../../../packages/whippet/src/compiler/diagnostics";
import { errorRanges, numberingGaps } from "./error-ranges";
import { errorDocs } from "./errors";

describe("error pages", () => {
  test("every diagnostic code has exactly one page, and every page a code", () => {
    const documented: string[] = errorDocs.map((doc) => doc.code);
    expect(new Set(documented).size).toBe(documented.length);
    expect(documented.sort()).toEqual(Object.keys(DIAGNOSTIC_CODES).sort());
  });

  test("numberingGaps lists the numbers a range skips", () => {
    const docs = (["WHIP3001", "WHIP3002", "WHIP3005"] as const).map((code) => ({
      code,
      summary: "",
      reason: [],
      fix: [],
      unchecked: null,
    }));
    expect(numberingGaps(docs)).toEqual(["WHIP3003", "WHIP3004"]);
    expect(errorRanges(docs)[0]?.label).toBe("3xxx");
  });
});
