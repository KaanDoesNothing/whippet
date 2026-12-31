/**
 * `class` on component calls (decision 0651) and rest props (decision 0652): the compiled component, the parser's
 * errors, `whippet check` at the call, and the declaration TypeScript importers see.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { compile } from "../../src/compiler/index";
import { parse } from "../../src/compiler/parser";
import { declaration } from "../../src/compiler/shadow/declaration";
import { importComponent, writeModule } from "../codegen/load";
import { problems, project, TYPE_CHECK_TIMEOUT } from "./helpers";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

const BUTTON = `@props
  class: string = ""
  variant: "default" | "outline" = "default"
  ...attrs

button(class="btn {variant} {className}" {...attrs})
  @children
`;

async function render(source: string, props: Record<string, unknown>): Promise<string> {
  const { code, diagnostics } = compile(source, { filename: "Button.whip", id: "test/Button" });
  expect(diagnostics).toEqual([]);
  const component = await importComponent(writeModule(code, "Button"), "Button");
  return component.render(props);
}

describe("class and rest props", () => {
  test("`class` is read as className and other attributes land on the element", () => {
    const { code, diagnostics } = compile(BUTTON, { filename: "Button.whip", id: "test/Button" });
    expect(diagnostics).toEqual([]);
    expect(code).toContain('const { class: className = (""), variant = ("default"), ...attrs } = $props;');
    expect(code).toContain("readonly [attribute: string]: unknown");
  });

  test("the parser keeps the rest line and refuses a type or a second one", () => {
    const { file } = parse(BUTTON, "Button.whip");
    const rest = file.props?.props.at(-1);
    expect(rest?.rest).toBe(true);
    expect(rest?.name).toBe("attrs");
    const typed = parse("@props\n  ...attrs: string\n\np\n", "A.whip");
    expect(typed.diagnostics.map((d) => d.code)).toEqual(["WHIP2008"]);
    const twice = parse("@props\n  ...a\n  ...b\n\np\n", "A.whip");
    expect(twice.diagnostics.map((d) => d.message)).toEqual([
      "A component has one rest prop: it already collects every attribute that is not a prop.",
    ]);
    const empty = parse("@props\n  ...\n\np\n", "A.whip");
    expect(empty.diagnostics.map((d) => d.code)).toEqual(["WHIP2008"]);
  });

  test("declarations for TypeScript importers take any attribute", () => {
    const { file } = parse(BUTTON, "Button.whip");
    const text = declaration(file, { filename: "Button.whip" });
    expect(text).toContain("readonly class?: string;");
    expect(text).toContain("readonly [attribute: string]: unknown;");
  });

  test("whippet check accepts class and attributes at a call, and still checks declared props", () => {
    const dir = project({
      "Button.whip": BUTTON,
      "Page.whip": `@import Button from "./Button.whip"

Button(class="w-full" variant="outline" aria-label="Save" data-id="1") Save
Button(variant="ghost") Wrong
`,
    });
    const found = problems(dir).filter((line) => !line.includes("WHIP9001"));
    expect(found).toHaveLength(1);
    expect(found[0]).toStartWith("Page.whip WHIP5001 4:");
  });

  test("a component without a rest prop still refuses unknown attributes", () => {
    const dir = project({
      "Card.whip": '@props\n  class: string = ""\n\ndiv(class={className})\n',
      "Page.whip": '@import Card from "./Card.whip"\n\nCard(class="p-4" title="x")\n',
    });
    const found = problems(dir).filter((line) => !line.includes("WHIP9001"));
    expect(found.map((line) => line.split(" ")[1])).toEqual(["WHIP5002"]);
  });

  test("a component reading className without declaring class is an unknown name", () => {
    const dir = project({ "Card.whip": "div(class={className})\n" });
    const found = problems(dir).filter((line) => !line.includes("WHIP9001"));
    expect(found.length).toBeGreaterThan(0);
  });
});

describe("rendering", () => {
  test("class merges with the element's classes; attributes and booleans are written", async () => {
    const html = await render(BUTTON, {
      class: "w-full",
      variant: "outline",
      "aria-label": "Save",
      disabled: true,
      hidden: false,
    });
    expect(html).toBe('<button class="btn outline w-full" aria-label="Save" disabled></button>');
  });

  test("an event handler attribute in the rest is refused, as in any spread", async () => {
    await expect(render(BUTTON, { onclick: "alert(1)" })).rejects.toThrow();
  });
});
