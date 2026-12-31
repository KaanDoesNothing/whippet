/**
 * Compound components (decision 0690): the `children:` line and `@children expr` in the parser, the analysis, the
 * compiled parent and parts, the rendered HTML, `whippet check` at the call and in the parent, and the declaration.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compile } from "../../src/compiler/index";
import { parse } from "../../src/compiler/parser";
import { declaration } from "../../src/compiler/shadow/declaration";
import { importComponent, writeModule } from "../codegen/load";
import { problems, project, TYPE_CHECK_TIMEOUT } from "./helpers";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

/** A part: its body renders nothing; the parent renders it. */
const ITEM = `@props
  value: string
  disabled: boolean = false
  on:select: string
  ...attrs
`;

/** A separator part without props. */
const RULE = `li(role="separator")
`;

/** A part that has parts of its own. */
const GROUP = `@import Item from "./Item.whip"

@props
  label: string
  children: Item
`;

/** The compound component. */
const MENU = `@import Item from "./Item.whip"
@import Rule from "./Rule.whip"
@import Group from "./Group.whip"

@props
  label: string
  children: Item | Rule | Group
  ...attrs

ul(aria-label={label} {...attrs})
  @for part in children
    @if part.name === "Item"
      li(data-value={part.props.value} aria-disabled={part.props.disabled} {...part.attrs})
        @children part.content
    @else if part.name === "Group"
      li(role="group" aria-label={part.props.label})
        @for item in part.children
          span(data-value={item.props.value})
            @children item.content
        @children part.content
    @else
      hr
  @children
`;

const CALLER = `@import Menu from "./Menu.whip"
@import Item from "./Item.whip"
@import Rule from "./Rule.whip"
@import Group from "./Group.whip"

@props
  more: boolean = true
  names: string[] = ["x", "y"]

Menu(label="Actions" class="menu")
  p Intro
  Item(value="edit" data-test="e") Edit {names.length}
  @if more
    Rule
    Item(value="copy" disabled) Copy
  @for name in names
    Item(value={name}) Item {name}
  Group(label="More")
    Item(value="g1") G1
    em Group note
`;

async function load(dir: string, name: string, source: string, others: Record<string, string> = {}) {
  for (const [other, text] of Object.entries(others)) {
    const result = compile(text, { filename: `${other}.whip`, id: `test/${other}` });
    expect(result.diagnostics).toEqual([]);
    writeModule(result.code, other, dir);
  }
  const { code, diagnostics } = compile(source, { filename: `${name}.whip`, id: `test/${name}` });
  expect(diagnostics).toEqual([]);
  writeModule(code, name, dir);
  return importComponent(dir, name);
}

let folder = 0;
const fresh = () => join(tmpdir(), `whippet-parts-${String(Date.now())}-${String((folder += 1))}`);

describe("parsing", () => {
  test("`children: A | B` lists the parts and is not a prop", () => {
    const { file, diagnostics } = parse(MENU, "Menu.whip");
    expect(diagnostics).toEqual([]);
    expect(file.props?.parts?.components.map((part) => part.name)).toEqual(["Item", "Rule", "Group"]);
    expect(file.props?.props.map((prop) => prop.name)).toEqual(["label", "attrs"]);
  });

  test("`@children expr` keeps the expression; plain `@children` has none", () => {
    const { file } = parse("@children part.content\n@children\n", "X.whip");
    expect(file.body.map((node) => (node.kind === "Children" ? (node.expression?.code ?? null) : node.kind))).toEqual([
      "part.content",
      null,
    ]);
  });

  test("a `children:` line that is not component names, or that has a default, is WHIP2008", () => {
    for (const line of ["children: string[]", "children: Item = null", "children:", "children: Item | "]) {
      const { diagnostics } = parse(`@props\n  ${line}\n`, "X.whip");
      expect(diagnostics.map((d) => d.code)).toEqual(["WHIP2008"]);
    }
    const twice = parse(`@import A from "./A.whip"\n@props\n  children: A\n  children: A\n`, "X.whip");
    expect(twice.diagnostics.map((d) => d.code)).toEqual(["WHIP2008"]);
  });
});

describe("analysis", () => {
  test("a part must be a default import of a .whip file (WHIP3033)", () => {
    const source = `@import { Item } from "./parts"\n@import type Rule from "./Rule.whip"\n@props\n  children: Item | Rule | Missing\n`;
    const { diagnostics } = compile(source, { filename: "X.whip", id: "x" });
    expect(diagnostics.map((d) => [d.code, d.span.start.line])).toEqual([
      ["WHIP3033", 4],
      ["WHIP3033", 4],
      ["WHIP3033", 4],
    ]);
  });

  test("a live component cannot have parts (WHIP3033) nor `@children expr` (WHIP3013)", () => {
    const source = `@import Item from "./Item.whip"\n@props\n  children: Item\n@server\n  state n = 0\n\ndiv\n  @children x\n`;
    const codes = compile(source, { filename: "X.whip", id: "x" }).diagnostics.map((d) => d.code);
    expect(codes).toContain("WHIP3033");
    expect(codes).toContain("WHIP3013");
  });

  test("`@children expr` reads server values: client state there is WHIP3015", () => {
    const source = `@client\n  state c = null\n\ndiv\n  @children c\n`;
    const codes = compile(source, { filename: "X.whip", id: "x" }).diagnostics.map((d) => d.code);
    expect(codes).toEqual(["WHIP3015"]);
  });
});

describe("rendering", () => {
  test("the parent receives its parts in order, with defaults, attributes, content and nested parts", async () => {
    const dir = fresh();
    const caller = await load(dir, "Caller", CALLER, { Item: ITEM, Rule: RULE, Group: GROUP, Menu: MENU });
    const html = await caller.render({});
    expect(html).toBe(
      '<ul aria-label="Actions" class="menu">' +
        '<li data-value="edit" aria-disabled="false" data-test="e">Edit 2</li>' +
        "<hr>" +
        '<li data-value="copy" aria-disabled="true">Copy</li>' +
        '<li data-value="x" aria-disabled="false">Item x</li>' +
        '<li data-value="y" aria-disabled="false">Item y</li>' +
        '<li role="group" aria-label="More"><span data-value="g1">G1</span><em>Group note</em></li>' +
        "<p>Intro</p></ul>",
    );
    expect(await caller.render({ more: false, names: [] })).toBe(
      '<ul aria-label="Actions" class="menu">' +
        '<li data-value="edit" aria-disabled="false" data-test="e">Edit 0</li>' +
        '<li role="group" aria-label="More"><span data-value="g1">G1</span><em>Group note</em></li>' +
        "<p>Intro</p></ul>",
    );
  });

  test("without content a compound component has no parts and no rest", async () => {
    const dir = fresh();
    const menu = await load(dir, "Menu", MENU, { Item: ITEM, Rule: RULE, Group: GROUP });
    expect(await menu.render({ label: "Empty" })).toBe('<ul aria-label="Empty"></ul>');
  });

  test("a part called on its own renders its own body", async () => {
    const dir = fresh();
    const rule = await load(dir, "Rule", RULE);
    expect(await rule.render({})).toBe('<li role="separator"></li>');
  });

  test("a handler on a part lands where the parent spreads its attributes, one root out", async () => {
    const dir = fresh();
    const caller = `@import Menu from "./Menu.whip"\n@import Item from "./Item.whip"\n\n@client\n  state n = 0\n\nMenu(label="A")\n  Item(value="a" on:select={n++}) A\n`;
    const client = `@import Item from "./Item.whip"\n@import Rule from "./Rule.whip"\n@import Group from "./Group.whip"\n\n@props\n  label: string\n  children: Item | Rule | Group\n\n@client\n  state open = false\n\nul(aria-label={label} show={open})\n  @for part in children\n    li({...part.attrs})\n      @children part.content\n`;
    const component = await load(dir, "Caller", caller, { Item: ITEM, Rule: RULE, Group: GROUP, Menu: client });
    const html = await component.render({});
    expect(html).toContain(
      'data-w-on="[{&quot;event&quot;:&quot;select&quot;,&quot;modifiers&quot;:[],&quot;fn&quot;:0,&quot;up&quot;:1}]"',
    );
    expect(html).toContain(">A</li>");
  });

  test("the compiled parent reads its parts first; content closures pass the collector", () => {
    const menu = compile(MENU, { filename: "Menu.whip", id: "test/Menu" }).code;
    expect(menu).toContain("parts: () => ({ Item, Rule, Group }),");
    expect(menu).toContain("const children = await $w.parts($ctx, { Item, Rule, Group }, $$p);");
    expect(menu).toContain("$o += await $w.rest($ctx, { Item, Rule, Group }, $$p);");
    expect(menu).toContain("$o += await $w.content((part.content), $$p);");
    const item = compile(ITEM, { filename: "Item.whip", id: "test/Item" }).code;
    expect(item).toContain("const { value, disabled = (false), ...$$rest } = $props;");
    const caller = compile(CALLER, { filename: "Caller.whip", id: "test/Caller" }).code;
    expect(caller).toContain("async ($$p = $$d, $$c?: $w.Collector) => {");
    expect(caller).toContain('"Item", $$c);');
  });
});

describe("whippet check", () => {
  test("parts, their props and `@children expr` are typed; a call that is not a part is WHIP5007", () => {
    const dir = project({
      "Item.whip": ITEM,
      "Rule.whip": RULE,
      "Group.whip": GROUP,
      "Menu.whip": MENU,
      // Without plain `@children`, a call that is not a part would never show.
      "Strict.whip": MENU.replace(/\n {2}@children\n$/, "\n"),
      // A part check is structural: a component with the same props as a part would pass, so this one has its own.
      "Other.whip": "@props\n  text: string\n\np {text}\n",
      "Caller.whip": CALLER,
      "Wrong.whip": `@import Strict from "./Strict.whip"\n@import Other from "./Other.whip"\n@import Item from "./Item.whip"\n\nStrict(label="A")\n  Item(value={1})\n  @if true\n    Other(text="x")\n`,
      // With plain `@children` it shows where the parent writes it, so it is allowed.
      "Right.whip": `@import Menu from "./Menu.whip"\n@import Other from "./Other.whip"\n\nMenu(label="A")\n  Other(text="x")\n`,
      "Bad.whip": `@import Item from "./Item.whip"\n\n@props\n  children: Item\n\n@for part in children\n  span {part.props.missing}\n  @children part.props.value\n`,
    });
    const found = problems(dir).filter((line) => !line.includes("WHIP9001"));
    const wrong = found.filter((line) => line.startsWith("Wrong.whip"));
    expect(wrong).toHaveLength(2);
    expect(wrong[0]).toStartWith("Wrong.whip WHIP5001 6:8");
    expect(wrong[1]).toStartWith("Wrong.whip WHIP5007 8:5 Other is not a part of Strict");
    expect(
      found.filter((line) => line.startsWith("Bad.whip")).map((line) => line.split(" ").slice(0, 3).join(" ")),
    ).toEqual(["Bad.whip WHIP5001 7:20", "Bad.whip WHIP5001 8:13"]);
    expect(found.filter((line) => !line.startsWith("Wrong.whip") && !line.startsWith("Bad.whip"))).toEqual([]);
  });

  test("the declaration lists the parts", () => {
    const { file } = parse(MENU, "Menu.whip");
    expect(declaration(file, { filename: "Menu.whip" })).toContain(
      '$$Component<{\n  readonly label: string;\n  readonly [attribute: string]: unknown;\n}, { readonly Item: typeof Item; readonly Rule: typeof Rule; readonly Group: typeof Group; readonly "@rest": true }>',
    );
  });
});
