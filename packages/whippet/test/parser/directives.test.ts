import { describe, expect, test } from "bun:test";
import { errors, first, parseOk, sliceOf } from "./helpers";

describe("@if", () => {
  test("branches with else if and else", () => {
    const node = first("@if a\n  p A\n// note\n@else if b\n  p B\n\n@else\n  p C\np after", "If");
    expect(node.branches.map((b) => [b.test?.code ?? null, b.children.length])).toEqual([
      ["a", 1],
      ["b", 1],
      [null, 1],
    ]);
    expect(node.span.end.line).toBe(8);
  });

  test("conditions continue over lines while brackets are open", () => {
    const node = first("@if check(\n  a,\n  b\n)\n  p ok", "If");
    expect(node.branches[0]?.test?.code).toBe("check(\n  a,\n  b\n)");
    expect(node.branches[0]?.children).toHaveLength(1);
  });

  test("errors", () => {
    expect(errors("@if\n  p")).toEqual(["WHIP2010 1:1"]);
    expect(errors("@else\n  p")).toEqual(["WHIP2007 1:1"]);
    expect(errors("@if a\n  p\n@else\n  p\n@else\n  p")).toEqual(["WHIP2007 5:1"]);
    expect(errors("@if a\n  p\n@else nope\n  p")).toEqual(["WHIP2011 3:7"]);
    expect(errors("@if a\n  p\n@else if\n  p")).toEqual(["WHIP2010 3:1"]);
    expect(errors("@if a\n  p\n@elseif b\n  p")).toEqual(["WHIP2001 3:1"]);
    expect(errors("@if a +\n  p")).toEqual(["WHIP2005 1:8"]);
    expect(errors("@if(a)\n  p")).toEqual(["WHIP2011 1:4"]);
  });
});

describe("@for", () => {
  test("item, index, iterable and key", () => {
    const source = "@for user, i in users.rows key user.id\n  p {user.name}\n@empty\n  p None";
    const node = first(source, "For");
    expect(sliceOf(source, node.item)).toBe("user");
    expect(node.index).toBe("i");
    expect(node.iterable.code).toBe("users.rows");
    expect(node.key?.code).toBe("user.id");
    expect(node.children).toHaveLength(1);
    expect(node.empty).toHaveLength(1);
  });

  test("destructuring, no key, words inside expressions", () => {
    const node = first("@for { a, b } in pairs\n  p", "For");
    expect([node.item.code, node.index, node.key]).toEqual(["{ a, b }", null, null]);
    const keyed = first('@for x in obj.key key x["in"]\n  p', "For");
    expect([keyed.iterable.code, keyed.key?.code]).toEqual(["obj.key", 'x["in"]']);
  });

  test("errors", () => {
    expect(errors("@for x items\n  p")).toEqual(["WHIP2006 1:1"]);
    expect(errors("@for x in\n  p")).toEqual(["WHIP2006 1:8"]);
    expect(errors("@for in xs\n  p")).toEqual(["WHIP2006 1:1"]);
    expect(errors("@for x, 1 in xs\n  p")).toEqual(["WHIP2006 1:7"]);
    expect(errors("@for x in xs key\n  p")).toEqual(["WHIP2006 1:14"]);
    expect(errors("@for x in xs key a +\n  p")).toEqual(["WHIP2005 1:21"]);
    expect(errors("@for 1 in xs\n  p")).toEqual(["WHIP2005 1:6"]);
    expect(errors("@empty\n  p")).toEqual(["WHIP2007 1:1"]);
    expect(errors("@for x in xs\n  p\n@empty\n  p\n@empty\n  p")).toEqual(["WHIP2007 5:1"]);
  });
});

describe("@match", () => {
  test("cases and default", () => {
    const node = first(
      '@match status\n  @case "a"\n    p A\n  // note\n  @case "b"\n    p B\n  @default\n    p other',
      "Match",
    );
    expect(node.subject.code).toBe("status");
    expect(node.cases.map((c) => [c.test.code, c.children.length])).toEqual([
      ['"a"', 1],
      ['"b"', 1],
    ]);
    expect(node.defaultCase).toHaveLength(1);
  });

  test("errors", () => {
    expect(errors("@match x\n  p hi\n  @case 1\n    p one")).toEqual(["WHIP2011 2:3"]);
    expect(errors("@match x\np")).toEqual(["WHIP2010 1:1"]);
    expect(errors("@match x\n  @default\n    p\n  @default\n    p")).toEqual(["WHIP2011 4:3"]);
    expect(errors("@case 1\n  p")).toEqual(["WHIP2007 1:1"]);
    expect(errors("@default\n  p")).toEqual(["WHIP2007 1:1"]);
    expect(errors("@match x\n  @case\n    p")).toEqual(["WHIP2010 2:3"]);
  });
});

describe("@let", () => {
  test("single and multi-line values", () => {
    expect(first("@let max = niceMax(1)", "Let")).toMatchObject({ name: "max" });
    const source = '@let links = [\n  { href: "/" },\n  { href: "/b" },\n] as const\np';
    const node = first(source, "Let");
    expect(node.value.code).toBe('[\n  { href: "/" },\n  { href: "/b" },\n] as const');
    expect(node.value.lineStarts).toEqual([13, 15, 32, 50]);
  });

  test("errors", () => {
    expect(errors("@let = 1")).toEqual(["WHIP2008 1:1"]);
    expect(errors("@let x 1")).toEqual(["WHIP2008 1:1"]);
    expect(errors("@let x == 1")).toEqual(["WHIP2008 1:1"]);
    expect(errors("@let x =")).toEqual(["WHIP2005 1:9"]);
    expect(errors("@let x = [1,\n2")).toEqual(["WHIP1004 1:10", "WHIP2003 2:1"]);
    expect(errors("@let x = 1\n  p")).toEqual(["WHIP1003 2:1"]);
  });
});

describe("composition and simple directives", () => {
  test("children, render, doctype, whippetHead, html", () => {
    const file = parseOk(
      "@doctype\nhtml\n  head\n    @whippetHead\n  body\n    @children\n    @render footer\n    @html raw",
    );
    expect(file.body.map((n) => n.kind)).toEqual(["Doctype", "Element"]);
    const html = file.body[1];
    if (html?.kind !== "Element") throw new Error("expected html");
    const body = html.children[1];
    expect(body?.kind === "Element" && body.children.map((c) => c.kind)).toEqual(["Children", "Render", "RawHtml"]);
  });

  test("local components", () => {
    const node = first(
      "@component NavLink(\n  label: string,\n  href?: string,\n)\n  a(href={href}) {label}",
      "LocalComponent",
    );
    expect(node.name).toBe("NavLink");
    expect(node.params.code).toBe("label: string,\nhref?: string,");
    expect(node.children).toHaveLength(1);
    expect(first("@component Divider()\n  hr", "LocalComponent").params.code).toBe("");
  });

  test("errors", () => {
    expect(errors("@children foo bar")).toEqual(["WHIP2005 1:15"]);
    expect(errors("@children foo\n  p")).toEqual(["WHIP1003 2:1"]);
    expect(errors("@doctype\n  p")).toEqual(["WHIP1003 2:1"]);
    expect(errors("@render")).toEqual(["WHIP2010 1:1"]);
    expect(errors("@render a b")).toEqual(["WHIP2011 1:11"]);
    expect(errors("@html")).toEqual(["WHIP2010 1:1"]);
    expect(errors("@slot x\n  p")).toEqual(["WHIP2007 1:1"]);
    expect(errors("@component card(x: string)\n  p")).toEqual(["WHIP2003 1:12"]);
    expect(errors("@component\n  p")).toEqual(["WHIP2008 1:1", "WHIP2003 1:11"]);
    expect(errors("@component A\n  p")).toEqual(["WHIP2008 1:1"]);
    expect(errors("@component A(x:)\n  p")).toEqual(["WHIP2005 1:16"]);
    expect(errors("@component A(x\n  p")).toEqual(["WHIP1004 1:13"]);
    expect(errors("@component A() extra")).toEqual(["WHIP2011 1:16"]);
    expect(errors("@iff x\n  p")).toEqual(["WHIP2001 1:1"]);
    expect(errors("@banana")).toEqual(["WHIP2001 1:1"]);
    expect(errors("@ x")).toEqual(["WHIP2001 1:1"]);
  });
});

describe("indentation", () => {
  test("tabs, odd widths and unexpected depth", () => {
    expect(errors("p\n\t| hi")).toEqual(["WHIP1001 2:1"]);
    expect(errors("p\n   | hi")).toEqual(["WHIP1002 2:1"]);
    expect(errors("p\n    | hi")).toEqual(["WHIP1003 2:1"]);
    expect(errors("  p")).toEqual(["WHIP1003 1:1"]);
  });

  test("errors in several places are all reported", () => {
    expect(errors("p\n\tspan\np(a=x)\n@if\n  p {b +}")).toEqual([
      "WHIP1001 2:1",
      "WHIP2004 3:3",
      "WHIP2010 4:1",
      "WHIP2005 5:9",
    ]);
  });
});
