import { describe, expect, test } from "bun:test";
import { findCalls, maskCode, splitParams } from "../../src/compiler/codegen/scan";
import { codeSpan, positionAt } from "../../src/compiler/codegen/positions";
import { code } from "./build";

describe("maskCode", () => {
  test("keeps length and line breaks, blanks strings and comments", () => {
    const source = `a("x\\"y", 'z') // c\n/* d\ne */ b`;
    const masked = maskCode(source);
    expect(masked).toHaveLength(source.length);
    expect(masked).toBe(`a("    ", ' ')     \n    \n     b`);
  });

  test("template literals keep their expressions, also nested", () => {
    expect(maskCode("`a${f(`b${g()}`)}c` + h")).toBe("` ${f(` ${g()}`)} ` + h");
    expect(maskCode("`\\`x`")).toBe("`   `");
  });

  test("unterminated strings and comments end at the line or the code", () => {
    expect(maskCode(`"abc\nd`)).toBe(`"   \nd`);
    expect(maskCode("/* x")).toBe("    ");
    expect(maskCode("`abc")).toBe("`   ");
  });

  test("braces outside templates", () => {
    expect(maskCode("{ a: `${ {b: 1} }` }")).toBe("{ a: `${ {b: 1} }` }");
  });
});

describe("findCalls", () => {
  test("finds plain calls only", () => {
    expect(findCalls("pending(a) || x.pending() || pending () || mypending()", "pending")).toEqual([0, 29]);
    expect(findCalls(`"pending()"`, "pending")).toEqual([]);
  });
});

describe("splitParams", () => {
  test("names, optional markers, types and defaults", () => {
    const result = splitParams(
      `label: string, href?: string = "/", onPick: (x: number) => void, map: Map<string, number> = new Map(), n = 1 >= 2`,
    );
    expect(result).toEqual({
      params: [
        { name: "label", optional: false, type: "string", defaultValue: null, offset: 0 },
        { name: "href", optional: true, type: "string", defaultValue: `"/"`, offset: 15 },
        { name: "onPick", optional: false, type: "(x: number) => void", defaultValue: null, offset: 36 },
        { name: "map", optional: false, type: "Map<string, number>", defaultValue: "new Map()", offset: 65 },
        { name: "n", optional: false, type: null, defaultValue: "1 >= 2", offset: 103 },
      ],
    });
  });

  test("empty lists and trailing commas", () => {
    expect(splitParams("")).toEqual({ params: [] });
    expect(splitParams("a: string,")).toEqual({
      params: [{ name: "a", optional: false, type: "string", defaultValue: null, offset: 0 }],
    });
  });

  test("invalid names and empty parts report an offset", () => {
    expect(splitParams("a: string, { b }: T")).toEqual({ error: 11 });
    expect(splitParams("a:")).toEqual({ error: 0 });
    expect(splitParams("a =")).toEqual({ error: 0 });
  });
});

describe("positions", () => {
  test("positionAt counts lines and columns", () => {
    expect(positionAt("ab\ncd\ne", 4)).toEqual({ offset: 4, line: 2, column: 2 });
    expect(positionAt("ab", 0)).toEqual({ offset: 0, line: 1, column: 1 });
    expect(positionAt("ab", 99)).toEqual({ offset: 2, line: 1, column: 3 });
  });

  test("codeSpan maps through dedented lines", () => {
    const source = "@let x = [\n    pending(),\n  ]";
    const node = { ...code("[\n  pending(),\n]", 9), lineStarts: [9, 13, 28] };
    const span = codeSpan(source, node, 4, 7);
    expect(span.start).toEqual({ offset: 15, line: 2, column: 5 });
    expect(span.end.offset).toBe(22);
  });

  test("codeSpan falls back to the span start without line starts", () => {
    const node = { ...code("abc", 3), lineStarts: [] };
    expect(codeSpan("xxxabc", node, 1, 1).start.offset).toBe(4);
  });
});
