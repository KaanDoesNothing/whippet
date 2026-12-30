import { describe, expect, test } from "bun:test";
import { formatDiagnostic, codeFrame } from "../../src/compiler/codeframe";
import type { Diagnostic } from "../../src/compiler/diagnostics";
import { lex, lineIndexAt, positionAt, spanAt } from "../../src/compiler/lexer";
import { findTopLevel, isSpacedWord, logicalLineEnd, matchBracket, scanCode } from "../../src/compiler/parse/scan";
import { closest } from "../../src/compiler/parse/suggest";
import { checkCode, parseImport } from "../../src/compiler/ts";

describe("lexer", () => {
  test("splits lines and measures indentation", () => {
    const { lines } = lex("p\n  a\r\n\t b\n\n");
    expect(lines.map((l) => [l.start, l.end, l.indentWidth, l.tabAt, l.blank])).toEqual([
      [0, 1, 0, -1, false],
      [2, 5, 2, -1, false],
      [7, 10, 3, 7, false],
      [11, 11, 0, -1, true],
      [12, 12, 0, -1, true],
    ]);
  });

  test("a byte order mark is not indentation", () => {
    const { lines } = lex("﻿p");
    expect(lines[0]?.indentWidth).toBe(0);
    expect(lines[0]?.contentStart).toBe(1);
  });

  test("maps offsets to positions", () => {
    const { lines } = lex("ab\ncd");
    expect(lineIndexAt(lines, 2)).toBe(0);
    expect(lineIndexAt(lines, 3)).toBe(1);
    expect(positionAt(lines, 4)).toEqual({ offset: 4, line: 2, column: 2 });
    expect(spanAt(lines, 3, 1).end.offset).toBe(3);
  });
});

describe("scanner", () => {
  test("matches brackets past strings, templates, regexes and comments", () => {
    const cases = [
      '(a=")" b)',
      "(f(`)${g(')')}`))",
      "(/\\)/.test(x))",
      "(a // )\n)",
      "(a /* ) */)",
      "(x = [1, 2] / 2)",
      "(return /[)]/)",
    ];
    for (const source of cases) expect(matchBracket(source, 0, source.length)).toMatchObject({ closed: true });
  });

  test("reports what stays open", () => {
    expect(matchBracket("(a, [b", 0, 6)).toEqual({ end: 6, closed: false, openAt: 4 });
    expect(matchBracket('("abc', 0, 5).openAt).toBe(1);
    expect(matchBracket("(`abc", 0, 5).openAt).toBe(1);
    expect(matchBracket("(`${a", 0, 5).openAt).toBe(2);
    expect(matchBracket("(/* a", 0, 5).openAt).toBe(1);
    expect(matchBracket("(a", 0, 2).openAt).toBe(0);
  });

  test("a mismatched closer is left for TypeScript", () => {
    expect(matchBracket("(a]b)", 0, 5)).toMatchObject({ end: 5, closed: true });
  });

  test("an unterminated string ends at the line break", () => {
    expect(logicalLineEnd("a = 'x\nb", 0)).toEqual({ end: 6, closed: true, openAt: -1 });
  });

  test("logical lines continue while brackets are open", () => {
    expect(logicalLineEnd("[\n1\n]\nx", 0).end).toBe(5);
    expect(logicalLineEnd("x", 0).end).toBe(1);
    expect(logicalLineEnd("f(\n", 0)).toMatchObject({ closed: false, openAt: 1 });
  });

  test("finds top-level characters and words", () => {
    expect(findTopLevel("f(a, b), c", 0, 10, (i) => "f(a, b), c"[i] === ",")).toBe(7);
    expect(findTopLevel("f(a, b)", 0, 7, (i) => "f(a, b)"[i] === ",")).toBe(-1);
    expect(isSpacedWord("x in y", 2, "in")).toBe(true);
    expect(isSpacedWord("x.in y", 2, "in")).toBe(false);
    expect(isSpacedWord("x int", 2, "in")).toBe(false);
  });

  test("visits identifiers once and stops on request", () => {
    const visited: number[] = [];
    scanCode("ab + cd", 0, 7, (i) => {
      visited.push(i);
      return false;
    });
    expect(visited).toEqual([0, 2, 3, 4, 5]);
  });

  test("division after values, regex after operators", () => {
    expect(matchBracket("(a / 2 / b)", 0, 11).closed).toBe(true);
    expect(matchBracket("(typeof /)/)", 0, 12).closed).toBe(true);
    expect(matchBracket("(x(/[/]/g))", 0, 11).closed).toBe(true);
    expect(matchBracket("(/a\n)", 0, 5).closed).toBe(true);
  });
});

describe("ts", () => {
  test("accepts each kind of code", () => {
    expect(checkCode("user.name", "expression")).toEqual([]);
    expect(checkCode("await load()", "expression")).toEqual([]);
    expect(checkCode("a // comment", "expression")).toEqual([]);
    expect(checkCode("if (!x) return\ny = 1", "statements")).toEqual([]);
    expect(checkCode("{ month: string }[]", "type")).toEqual([]);
    expect(checkCode("label: string, href?: string", "params")).toEqual([]);
    expect(checkCode("{ a, b }", "pattern")).toEqual([]);
  });

  test("reports problems as offsets into the code", () => {
    expect(checkCode("a +", "expression")).toEqual([{ message: "Unexpected token", start: 3, end: 3, help: null }]);
  });

  test("rejects code that escapes its scaffold", () => {
    expect(checkCode("a) + (b", "expression")[0]?.message).toBe("Expected a single expression.");
    expect(checkCode("a); (b", "expression")[0]?.message).toBe("Expected a single expression.");
    expect(checkCode("} function f() {", "statements")[0]?.message).toBe("Expected statements.");
  });

  test("parses imports", () => {
    expect(parseImport('import type { User } from "../db"').info).toEqual({ source: "../db", typeOnly: true });
    expect(parseImport('import "./x.css"').info).toEqual({ source: "./x.css", typeOnly: false });
    expect(parseImport("const a = 1").problems[0]?.message).toBe("Expected one import statement.");
    expect(parseImport("import { from").info).toBeNull();
  });
});

describe("suggestions", () => {
  test("finds close names and ignores distant ones", () => {
    expect(closest("fro", ["for", "if"])).toBe("for");
    expect(closest("iff", ["if", "for"])).toBe("if");
    expect(closest("banana", ["if", "for"])).toBeNull();
  });
});

describe("code frames", () => {
  const span = (line: number, column: number, endLine: number, endColumn: number): Diagnostic["span"] => ({
    start: { offset: 0, line, column },
    end: { offset: 0, line: endLine, column: endColumn },
  });

  test("formats a diagnostic with context and help", () => {
    const diagnostic: Diagnostic = {
      code: "WHIP2004",
      severity: "error",
      message: "Quote the value.",
      span: span(3, 3, 3, 9),
      suggestion: 'Write `href="x"`.',
    };
    expect(formatDiagnostic(diagnostic, "p\nul\na(href=x)", "t.whip")).toBe(
      [
        "error WHIP2004: Quote the value.",
        "  --> t.whip:3:3",
        "   |",
        " 1 | p",
        " 2 | ul",
        " 3 | a(href=x)",
        "   |   ^^^^^^",
        '   = help: Write `href="x"`.',
      ].join("\n"),
    );
  });

  test("shows tabs as two spaces and underlines multi-line spans to the line end", () => {
    const diagnostic: Diagnostic = { code: "WHIP1001", severity: "error", message: "m", span: span(1, 2, 2, 1) };
    expect(codeFrame(diagnostic, "\tabc\n")).toBe(["   |", " 1 |   abc", "   |   ^^^"].join("\n"));
  });

  test("handles empty lines and empty spans", () => {
    const diagnostic: Diagnostic = { code: "WHIP2010", severity: "error", message: "m", span: span(2, 1, 2, 1) };
    expect(codeFrame(diagnostic, "p\n")).toBe(["   |", " 1 | p", " 2 |", "   | ^"].join("\n"));
  });
});
