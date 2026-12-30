import { describe, expect, test } from "bun:test";
import { parse } from "../../src/compiler/parser";
import { errors, first, parseOk, templateText } from "./helpers";

describe("decision 0007", () => {
  test("§3: backslashes and braces in text", () => {
    const el = first("p a \\{b} c \\\\ d \\n e } f", "Element");
    const text = el.children[0];
    expect(text?.kind === "Text" && templateText(text.content)).toBe("a {b} c \\ d \\n e } f");
  });

  test("§3: backslashes in quoted attributes", () => {
    const [attr] = first('p(title="\\\\{x}\\{y} \\z")', "Element").attributes;
    expect(attr?.kind === "Attribute" && attr.value?.kind === "Template" && templateText(attr.value)).toBe(
      "\\{x}{y} \\z",
    );
  });

  test("§4: empty control-flow branches are an error", () => {
    expect(errors("@if a\np")).toEqual(["WHIP2010 1:1"]);
    expect(errors("@if a\n  p\n@else if b\n@else\n  p")).toEqual(["WHIP2010 3:1"]);
    expect(errors("@if a\n  p\n@else\np")).toEqual(["WHIP2010 3:1"]);
    expect(errors("@for x in xs\n@empty\n  p")).toEqual(["WHIP2010 1:1"]);
    expect(errors("@for x in xs\n  p\n@empty")).toEqual(["WHIP2010 3:1"]);
    expect(errors("@match x\n  @case 1\n  @default\n    p")).toEqual(["WHIP2010 2:3"]);
    expect(errors("@match x\n  @case 1\n    p\n  @default")).toEqual(["WHIP2010 4:3"]);
    const [diagnostic] = parse("@if a\n", "t.whip").diagnostics;
    expect(diagnostic?.suggestion).toBe("Indent content under `@if`, or remove the branch.");
  });

  test("§4: comments are not content, empty actions are fine", () => {
    expect(errors("@if a\n  // nothing yet\np")).toEqual(["WHIP2010 1:1"]);
    expect(errors("@server\n  action refresh()\np")).toEqual([]);
  });

  test("§5: quotes inside braces in a quoted attribute", () => {
    const [attr] = first('span(class="badge-{tone ?? "neutral"}")', "Element").attributes;
    expect(attr?.kind === "Attribute" && attr.value?.kind === "Template" && templateText(attr.value)).toBe(
      'badge-{tone ?? "neutral"}',
    );
    expect(first('p(title="{a ? ")" : "b"}" x="1") text', "Element").attributes).toHaveLength(2);
    expect(first("p(title='{`a${b}`}')", "Element").attributes).toHaveLength(1);
  });

  test("§6: @component parameters in @props form", () => {
    const node = first(
      '@component Badge(label: string, tone: "good" | "bad" = "good")\n  span {label}',
      "LocalComponent",
    );
    expect(node.params.code).toBe('label: string, tone: "good" | "bad" = "good"');
    expect(errors("@component Badge(label string)\n  span")).toEqual(["WHIP2005 1:24"]);
  });

  test("§7: Name() is the same as Name", () => {
    const a = parseOk("Banner").body[0];
    const b = parseOk("Banner()").body[0];
    expect(a?.kind === "ComponentCall" && a.attributes).toEqual([]);
    expect(b?.kind === "ComponentCall" && b.attributes).toEqual([]);
  });

  test("unclosed quoted values report the forgotten brace", () => {
    expect(errors('a(title="{x")')).toEqual(["WHIP1004 1:10"]);
  });
});
