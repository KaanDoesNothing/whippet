/**
 * `{expr}(attrs)`, an element whose tag the server chooses (decision 0673): the parser, rendering, the tags refused
 * at render time, the analysis of where the tag is computed, and `whippet check`.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { compile } from "../../src/compiler/index";
import { parse } from "../../src/compiler/parser";
import { isVoid, tag } from "../../src/server/tag";
import { importComponent, writeModule } from "../codegen/load";
import { problems, project, TYPE_CHECK_TIMEOUT } from "./helpers";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

const POLY = `@props
  as: keyof HTMLElementTagNameMap = "button"
  ...attrs

{as}.btn(type={as === "button" ? "button" : null} {...attrs})
  span Go
`;

async function render(props: Record<string, unknown>): Promise<string> {
  const { code, diagnostics } = compile(POLY, { filename: "Poly.whip", id: "test/Poly" });
  expect(diagnostics).toEqual([]);
  const component = await importComponent(writeModule(code, "Poly"), "Poly");
  return component.render(props);
}

describe("parsing", () => {
  test("a braced expression at the start of a line is the tag", () => {
    const { file, diagnostics } = parse(POLY, "Poly.whip");
    expect(diagnostics).toEqual([]);
    const element = file.body[0];
    expect(element?.kind === "Element" ? [element.tag?.code, element.classes] : null).toEqual(["as", ["btn"]]);
  });

  test("an empty or unclosed brace is still an error", () => {
    expect(parse("{}(x)\n", "A.whip").diagnostics.map((d) => d.code)).toEqual(["WHIP2003"]);
    expect(parse("{as\n", "A.whip").diagnostics.length).toBeGreaterThan(0);
  });
});

describe("rendering", () => {
  test("the element is written with the chosen tag, and a void tag has no content", async () => {
    expect(await render({})).toBe('<button class="btn" type="button"><span>Go</span></button>');
    expect(await render({ as: "a", href: "/x" })).toBe('<a class="btn" href="/x"><span>Go</span></a>');
    expect(await render({ as: "hr" })).toBe('<hr class="btn">');
  });

  test("tags whose content is not text, and names that are not elements, are refused", async () => {
    await expect(render({ as: "script" })).rejects.toThrow(TypeError);
    expect(() => tag("img onerror=x")).toThrow(TypeError);
    expect(() => tag(42)).toThrow(TypeError);
    expect(tag("My-Card")).toBe("my-card");
    expect(isVoid("img")).toBe(true);
    expect(isVoid("div")).toBe(false);
  });
});

describe("checks", () => {
  test("client state cannot choose the tag: the server writes it once", () => {
    const { diagnostics } = compile('@client\n  state t = "a"\n\n{t} x\n', { filename: "A.whip", id: "A" });
    expect(diagnostics.map((d) => d.code)).toEqual(["WHIP3015"]);
  });

  test("whippet check needs an element name", () => {
    const dir = project({
      "Poly.whip": POLY,
      "Page.whip": '@import Poly from "./Poly.whip"\n\nPoly(as="a")\nPoly(as="nope")\n{"sectio"} x\n',
    });
    const found = problems(dir)
      .filter((line) => !line.includes("WHIP9001"))
      .map((line) => line.split(" ").slice(0, 3).join(" "));
    expect(found).toEqual(["Page.whip WHIP5001 4:6", "Page.whip WHIP5001 5:2"]);
  });
});
