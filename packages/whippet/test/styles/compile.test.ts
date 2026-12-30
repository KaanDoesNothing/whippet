import { describe, expect, test } from "bun:test";
import { compile } from "../../src/compiler/index";
import { scopeAttribute, styleHeader, styleSpan } from "../../src/compiler/index";
import { parse } from "../../src/compiler/parser";

const ID = "app/components/Card";
const ATTR = scopeAttribute(ID);
const run = (source: string, css?: string) =>
  compile(source, { filename: "app/components/Card.whip", id: ID, ...(css === undefined ? {} : { css }) });
const codes = (source: string) => run(source).diagnostics.map((d) => [d.code, d.span.start.line, d.span.start.column]);

describe("@style in compile()", () => {
  test("scopes the stylesheet and marks every element of the file", () => {
    const result = run(
      "@style\n  .card { padding: 1rem }\n  .card h2 { margin: 0 }\n\n.card\n  h2 Title\n  svg\n    path\n",
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.css).toBe(`.card[${ATTR}] { padding: 1rem }\n.card[${ATTR}] h2[${ATTR}] { margin: 0 }`);
    expect(result.code).toContain(`<div ${ATTR} class=\\"card\\"><h2 ${ATTR}>Title</h2><svg ${ATTR}><path ${ATTR}>`);
    expect(result.code).toContain(`styles: { css: ${JSON.stringify(result.css)}, uses: () => [] },`);
  });

  test("leaves document and head elements unmarked", () => {
    const source =
      '@style\n  p { }\n\n@doctype\nhtml\n  head\n    title T\n    meta(charset="utf-8")\n  body\n    p Hi\n';
    const { code } = run(source);
    expect(code).toContain(`<html><head><title>T</title><meta charset=\\"utf-8\\"></head><body><p ${ATTR}>Hi</p>`);
  });

  test("marks elements of local components, slot content and spreads", () => {
    const source =
      '@style\n  b { }\n\n@component Local(x: string)\n  b {x}\n\nCard\n  i slot\nLocal(x="1")\nspan({...rest})\n';
    const { code } = run(source);
    expect(code).toContain(`<b ${ATTR}>`);
    expect(code).toContain(`<i ${ATTR}>slot</i>`);
    expect(code).toContain(`<span ${ATTR}`);
  });

  test("global styles mark nothing", () => {
    const result = run("@style global\n  :global(body) { margin: 0 }\n\np Hi\n");
    expect(result.css).toBe("body { margin: 0 }");
    expect(result.code).toContain('"<p>Hi</p>"');
  });

  test("an empty section produces no styles and no attribute", () => {
    const result = run("@style\n\np Hi\n");
    expect(result.css).toBeUndefined();
    expect(result.code).not.toContain("styles:");
    expect(result.code).not.toContain("data-w-");
  });

  test("files without @style list the imports that may carry styles", () => {
    const source =
      '@import Card from "./Card.whip"\n@import "./theme.scss"\n@import type { X } from "./types.whip"\n@import { x } from "./util"\n\nCard\n';
    const { code } = run(source);
    expect(code).toContain('import * as $u0 from "./Card.whip";\nimport * as $u1 from "./theme.scss";\n');
    expect(code).not.toContain("$u2");
    expect(code).toContain("styles: { css: null, uses: () => [$u0.default, $u1.default] },");
  });

  test("uses the preprocessed CSS the loader passes", () => {
    const result = run("@style scss\n  .a { .b { x: y } }\n\np\n", ".a .b { x: y }");
    expect(result.css).toBe(`.a[${ATTR}] .b[${ATTR}] { x: y }`);
  });

  test("other languages without the loader are WHIP3007 at the header", () => {
    const result = run("@style less\n  @a: 1;\n\np\n");
    expect(result.code).toBe("");
    expect(result.diagnostics.map((d) => [d.code, d.span.start.column, d.span.end.column])).toEqual([
      ["WHIP3007", 1, 12],
    ]);
  });

  test("CSS problems are WHIP3006 at their line in the .whip file", () => {
    expect(codes("@style\n  .a { color: red }\n  .b { color: blue\n\np\n")).toEqual([["WHIP3006", 3, 6]]);
    expect(codes('@style\n  @import "x.css";\n\np\n')).toEqual([["WHIP3006", 2, 3]]);
  });

  test("problems in preprocessed CSS go on the header", () => {
    const result = run("@style scss\n  .a { }\n\np\n", ".a { color: red");
    expect(result.diagnostics.map((d) => [d.code, d.span.start.line])).toEqual([["WHIP3006", 1]]);
  });

  test("interpolation is WHIP4002 at the braces", () => {
    expect(codes("@style\n  .a { color: {accent} }\n\np\n")).toEqual([["WHIP4002", 2, 15]]);
    const [diagnostic] = run("@style\n  .a { color: {accent} }\n\np\n").diagnostics;
    expect(diagnostic?.suggestion).toContain("style:prop");
  });

  test("`scoped` is an error that says to remove it", () => {
    const [diagnostic] = run("@style scoped\n  p {}\n\np\n").diagnostics;
    expect(diagnostic?.code).toBe("WHIP2008");
    expect(diagnostic?.suggestion).toBe("Styles are scoped by default; remove `scoped`.");
  });

  test("@whippetHead calls the runtime's head()", () => {
    expect(run("@doctype\nhtml\n  head\n    @whippetHead\n").code).toContain(
      '"<!DOCTYPE html><html><head>" + $w.head() + "</head></html>"',
    );
  });
});

describe("style positions", () => {
  const source = "@style scss  \n  .a {\n    color: $x;\n  }\n\np\n";
  const style = parse(source, "A.whip").file.style;
  if (style === null) throw new Error("no style");

  test("styleHeader spans the @style line", () => {
    const header = styleHeader(source, style);
    expect([header.start.line, header.start.column, header.end.line, header.end.column]).toEqual([1, 1, 1, 14]);
    const crlf = "@style\r\n  p {}\r\n";
    const crlfStyle = parse(crlf, "B.whip").file.style;
    if (crlfStyle !== null) expect(styleHeader(crlf, crlfStyle).end.column).toBe(7);
    const last = "@style";
    const lastStyle = parse(last, "C.whip").file.style;
    if (lastStyle !== null) expect(styleHeader(last, lastStyle).end.column).toBe(7);
  });

  test("styleSpan maps stylesheet lines and columns to the file", () => {
    const span = styleSpan(source, style, 2, 12);
    expect([span.start.line, span.start.column]).toEqual([3, 14]);
    expect(styleSpan(source, style, 9, 1).start.line).toBe(1);
    expect(styleSpan(source, style, 0, 1).start.line).toBe(1);
    expect(styleSpan(source, style, 3, 99).start.column).toBe(4);
  });
});
