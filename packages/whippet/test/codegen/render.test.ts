/**
 * Rendering of each static construct, through generated code, checked against exact HTML.
 */
import { describe, expect, test } from "bun:test";
import type { LocalComponent, MarkupNode } from "../../src/compiler/ast";
import { generate } from "../../src/compiler/codegen";
import { attr, call, code, el, file, prop, props, SPAN, text, tpl } from "./build";
import { importComponent, renderFile, writeModule } from "./load";

const render = (body: MarkupNode[], values: Record<string, unknown> = {}, propList = props()) =>
  renderFile(file(body, { props: propList }), values);

const ifNode = (branches: { test: string | null; children: MarkupNode[] }[]): MarkupNode => ({
  kind: "If",
  branches: branches.map((branch) => ({
    test: branch.test === null ? null : code(branch.test),
    children: branch.children,
    span: SPAN,
  })),
  span: SPAN,
});

const forNode = (options: {
  item: string;
  index?: string;
  iterable: string;
  children: MarkupNode[];
  empty?: MarkupNode[];
}): MarkupNode => ({
  kind: "For",
  item: code(options.item),
  index: options.index ?? null,
  iterable: code(options.iterable),
  key: null,
  children: options.children,
  empty: options.empty ?? null,
  span: SPAN,
});

const local = (name: string, params: string, children: MarkupNode[]): LocalComponent => ({
  kind: "LocalComponent",
  name,
  params: code(params),
  children,
  span: SPAN,
});

describe("elements and text", () => {
  test("a missing tag name means div; class and id shorthand", async () => {
    expect(await render([el("", { classes: ["card", "big"], id: "main" })])).toBe(
      `<div class="card big" id="main"></div>`,
    );
  });

  test("void elements have no closing tag", async () => {
    expect(await render([el("br"), el("img", { attrs: [attr("alt", "x")] })])).toBe(`<br><img alt="x">`);
  });

  test("siblings get no whitespace; adjacent text lines join with one space", async () => {
    const html = await render([
      el("p", { children: [text("one"), text("two"), el("b", { children: [text("x")] }), text("three")] }),
      el("p"),
    ]);
    expect(html).toBe(`<p>one two<b>x</b>three</p><p></p>`);
  });

  test("literal text passes through; values are escaped", async () => {
    const html = await render(
      [el("p", { children: [text("a <i>b</i> & ", code("value"))] })],
      {
        value: "<i>c</i> & 'd'",
      },
      props(prop("value", "string")),
    );
    expect(html).toBe(`<p>a <i>b</i> & &lt;i&gt;c&lt;/i&gt; &amp; &#39;d&#39;</p>`);
  });

  test("null and undefined render nothing; other values render as text", async () => {
    const html = await render([
      el("p", { children: [text(code("null"), code("undefined"), code("0"), code("false"), code("1.5"))] }),
    ]);
    expect(html).toBe(`<p>0false1.5</p>`);
  });

  test("@html writes the value unescaped", async () => {
    const html = await render([{ kind: "RawHtml", expression: code(`"<b>x</b>"`), span: SPAN }]);
    expect(html).toBe(`<b>x</b>`);
  });

  test("@doctype and @whippetHead", async () => {
    expect(
      await render([
        { kind: "Doctype", span: SPAN },
        { kind: "WhippetHead", span: SPAN },
      ]),
    ).toBe("<!DOCTYPE html>");
  });

  test("expressions ending in a line comment still compile", async () => {
    expect(await render([el("p", { children: [text(code("1 + 1 // two"))] })])).toBe(`<p>2</p>`);
  });
});

describe("attributes", () => {
  const one = async (attribute: ReturnType<typeof attr>, value?: unknown) =>
    render([el("a", { attrs: [attribute] })], { v: value }, props(prop("v", "unknown")));

  test("literal, bare and aria/data bare values", async () => {
    expect(await render([el("input", { attrs: [attr("required"), attr("aria-hidden"), attr("data-x")] })])).toBe(
      `<input required aria-hidden="true" data-x="true">`,
    );
  });

  test("literal values escape only the double quote", async () => {
    expect(await one(attr("title", `a "b" &amp; c`))).toBe(`<a title="a &quot;b&quot; &amp; c"></a>`);
  });

  test("null, undefined and false omit; true writes bare", async () => {
    const a = attr("disabled", code("v"));
    expect(await one(a, null)).toBe(`<a></a>`);
    expect(await one(a, undefined)).toBe(`<a></a>`);
    expect(await one(a, false)).toBe(`<a></a>`);
    expect(await one(a, true)).toBe(`<a disabled></a>`);
    expect(await one(a, 0)).toBe(`<a disabled="0"></a>`);
  });

  test("aria-* and data-* write true and false", async () => {
    const a = attr("aria-expanded", code("v"));
    expect(await one(a, false)).toBe(`<a aria-expanded="false"></a>`);
    expect(await one(a, true)).toBe(`<a aria-expanded="true"></a>`);
    expect(await one(a, null)).toBe(`<a></a>`);
    expect(await one(attr("data-id", code("v")), false)).toBe(`<a data-id="false"></a>`);
  });

  test("interpolated quoted values", async () => {
    expect(await one(attr("title", tpl("Hi ", code("v"), "!")), `<Ada & "Bo">`)).toBe(
      `<a title="Hi &lt;Ada &amp; &quot;Bo&quot;&gt;!"></a>`,
    );
    expect(await one(attr("title", tpl("Hi ", code("v"))), null)).toBe(`<a title="Hi "></a>`);
  });

  test("conditional classes merge with shorthand and class attributes", async () => {
    const element = el("a", {
      classes: ["btn"],
      attrs: [
        attr("class", "big"),
        { kind: "ClassToggle", className: "active", expression: code("v"), span: SPAN },
        { kind: "ClassToggle", className: "off", expression: code("!v"), span: SPAN },
      ],
    });
    const list = props(prop("v", "boolean"));
    expect(await render([element], { v: true }, list)).toBe(`<a class="btn big active"></a>`);
    expect(await render([element], { v: false }, list)).toBe(`<a class="btn big off"></a>`);
  });

  test("a class from a toggle alone is omitted when off", async () => {
    const element = el("a", {
      attrs: [{ kind: "ClassToggle", className: "on", expression: code("v"), span: SPAN }, attr("href", "/")],
    });
    const list = props(prop("v", "boolean"));
    expect(await render([element], { v: false }, list)).toBe(`<a href="/"></a>`);
    expect(await render([element], { v: true }, list)).toBe(`<a class="on" href="/"></a>`);
  });

  test("dynamic and interpolated class attributes", async () => {
    const list = props(prop("v", "string | null"));
    expect(await render([el("a", { classes: ["x"], attrs: [attr("class", code("v"))] })], { v: "y" }, list)).toBe(
      `<a class="x y"></a>`,
    );
    expect(await render([el("a", { attrs: [attr("class", tpl("c-", code("v")))] })], { v: "<z>" }, list)).toBe(
      `<a class="c-&lt;z&gt;"></a>`,
    );
    expect(await render([el("a", { attrs: [attr("class", code("v"))] })], { v: null }, list)).toBe(`<a></a>`);
  });

  test("id shorthand with id-less attribute order", async () => {
    const element = el("nav", {
      id: "nav",
      attrs: [
        { kind: "ClassToggle", className: "open", expression: code("true"), span: SPAN },
        attr("aria-label", "Main"),
      ],
    });
    expect(await render([element])).toBe(`<nav id="nav" class="open" aria-label="Main"></nav>`);
  });

  test("style properties merge with a literal style", async () => {
    const element = el("div", {
      attrs: [
        attr("style", "color: red;"),
        { kind: "StyleProperty", property: "height", value: tpl(code("v"), "%"), span: SPAN },
        { kind: "StyleProperty", property: "--gap", value: code("v"), span: SPAN },
      ],
    });
    expect(await render([element], { v: 50 }, props(prop("v", "number")))).toBe(
      `<div style="color: red; height: 50%; --gap: 50"></div>`,
    );
  });

  test("literal style properties are written at compile time", async () => {
    const element = el("div", {
      attrs: [{ kind: "StyleProperty", property: "width", value: tpl("10px"), span: SPAN }],
    });
    expect(await render([element])).toBe(`<div style="width: 10px"></div>`);
  });

  test("a dynamic style attribute", async () => {
    const element = el("div", { attrs: [attr("style", code("v"))] });
    const list = props(prop("v", "string"));
    expect(await render([element], { v: "color: blue" }, list)).toBe(`<div style="color: blue"></div>`);
    expect(await render([element], { v: "x: expression(alert(1))" }, list)).toBe(`<div></div>`);
  });

  test("empty literal class and style write nothing", async () => {
    expect(await render([el("div", { attrs: [attr("class", ""), attr("style", " ")] })])).toBe(`<div></div>`);
  });

  test("spread attributes merge in order", async () => {
    const element = el("a", {
      classes: ["btn"],
      id: "x",
      attrs: [
        attr("title", "first"),
        { kind: "Spread", expression: code("v"), span: SPAN },
        attr("rel", tpl("no", code(`"follow"`))),
        attr("download"),
        attr("lang", code(`"en"`)),
        { kind: "ClassToggle", className: "on", expression: code("true"), span: SPAN },
        { kind: "StyleProperty", property: "color", value: tpl("red"), span: SPAN },
        { kind: "StyleProperty", property: "width", value: code(`"1px"`), span: SPAN },
      ],
    });
    const html = await render(
      [element],
      { v: { title: "second", class: "big", href: "/a" } },
      props(prop("v", "object")),
    );
    expect(html).toBe(
      `<a class="btn big on" id="x" title="second" href="/a" rel="nofollow" download lang="en" style="color: red; width: 1px"></a>`,
    );
  });
});

describe("control flow", () => {
  test("@if, @else if, @else", async () => {
    const node = ifNode([
      { test: "v > 1", children: [text("big")] },
      { test: "v === 1", children: [text("one")] },
      { test: null, children: [text("small")] },
    ]);
    const list = props(prop("v", "number"));
    expect(await render([node], { v: 5 }, list)).toBe("big");
    expect(await render([node], { v: 1 }, list)).toBe("one");
    expect(await render([node], { v: 0 }, list)).toBe("small");
  });

  test("@for with index and @empty", async () => {
    const node = forNode({
      item: "item",
      index: "i",
      iterable: "items",
      children: [el("li", { children: [text(code("i"), ": ", code("item"))] })],
      empty: [el("p", { children: [text("none")] })],
    });
    const list = props(prop("items", "string[]"));
    expect(await render([node], { items: ["a", "b"] }, list)).toBe(`<li>0: a</li><li>1: b</li>`);
    expect(await render([node], { items: [] }, list)).toBe(`<p>none</p>`);
  });

  test("@for with a destructuring pattern, without index", async () => {
    const node = forNode({ item: "{ a, b }", iterable: "rows", children: [text(code("a + b"))] });
    expect(
      await render(
        [node],
        {
          rows: [
            { a: 1, b: 2 },
            { a: 3, b: 4 },
          ],
        },
        props(prop("rows", "unknown[]")),
      ),
    ).toBe("3 7".replace(" ", ""));
  });

  test("@for with @empty but no index", async () => {
    const node = forNode({ item: "x", iterable: "xs", children: [text(code("x"))], empty: [text("none")] });
    const list = props(prop("xs", "number[]"));
    expect(await render([node], { xs: [1, 2] }, list)).toBe("12");
    expect(await render([node], { xs: [] }, list)).toBe("none");
  });

  test("@match with @case and @default", async () => {
    const node: MarkupNode = {
      kind: "Match",
      subject: code("status"),
      cases: [
        { test: code(`"paid"`), children: [text("Paid")], span: SPAN },
        { test: code(`"pending"`), children: [text("Pending")], span: SPAN },
      ],
      defaultCase: [text("Other")],
      span: SPAN,
    };
    const list = props(prop("status", "string"));
    expect(await render([node], { status: "paid" }, list)).toBe("Paid");
    expect(await render([node], { status: "pending" }, list)).toBe("Pending");
    expect(await render([node], { status: "x" }, list)).toBe("Other");
  });

  test("@match without @default renders nothing for other values", async () => {
    const node: MarkupNode = {
      kind: "Match",
      subject: code("1"),
      cases: [{ test: code("2"), children: [text("two")], span: SPAN }],
      defaultCase: null,
      span: SPAN,
    };
    expect(await render([node])).toBe("");
  });

  test("@let", async () => {
    const node: MarkupNode = {
      kind: "Let",
      name: "total",
      value: code("[1, 2, 3].reduce((a, b) => a + b, 0)"),
      span: SPAN,
    };
    expect(await render([node, text(code("total"))])).toBe("6");
  });
});

describe("props", () => {
  test("defaults apply to missing and undefined props", async () => {
    const list = props(prop("label", "string"), prop("href", "string | null", "null"), prop("n", "number", "2 * 2"));
    const body = [text(code("label"), " ", code("String(href)"), " ", code("n"))];
    expect(await render(body, { label: "x" }, list)).toBe("x null 4");
    expect(await render(body, { label: "x", href: "/a", n: undefined }, list)).toBe("x /a 4");
  });
});

describe("composition", () => {
  test("local components with props, children and slots", async () => {
    const card = local("Card", 'title: string, tone: string = "plain"', [
      el("section", {
        attrs: [attr("class", code("tone"))],
        children: [
          el("h2", { children: [text(code("title"))] }),
          { kind: "Children", span: SPAN },
          { kind: "Render", name: "footer", span: SPAN },
          { kind: "Render", name: "missing", span: SPAN },
        ],
      }),
    ]);
    const body: MarkupNode[] = [
      card,
      call(
        "Card",
        [attr("title", tpl("Hi ", code("name")))],
        [el("p", { children: [text("body")] })],
        [{ name: "footer", children: [text("foot")] }],
      ),
      call("Card", [attr("title", "Bare"), attr("tone", "loud")]),
    ];
    expect(await render(body, { name: "<Ada>" }, props(prop("name", "string")))).toBe(
      `<section class="plain"><h2>Hi &lt;Ada&gt;</h2><p>body</p>foot</section>` +
        `<section class="loud"><h2>Bare</h2></section>`,
    );
  });

  test("@children inside a call's content refers to the outer component", async () => {
    const box = local("Box", "", [el("div", { children: [{ kind: "Children", span: SPAN }] })]);
    const wrapper = local("Wrapper", "", [call("Box", [], [{ kind: "Children", span: SPAN }])]);
    const body = [box, wrapper, call("Wrapper", [], [text("inner")])];
    expect(await render(body)).toBe(`<div>inner</div>`);
  });

  test("component props: bare, code, spread, empty text and __proto__", async () => {
    const show = local("Show", "", [text(code("JSON.stringify($props)"))]);
    const body = [
      show,
      call("Show", [
        attr("flag"),
        attr("n", code("1 + 1")),
        { kind: "Spread", expression: code(`{ extra: "x" }`), span: SPAN },
        attr("empty", tpl()),
        attr("data-x", tpl(code("null"), "!")),
        attr("__proto__", "safe"),
      ]),
    ];
    expect(await render(body)).toBe(
      `{&quot;flag&quot;:true,&quot;n&quot;:2,&quot;extra&quot;:&quot;x&quot;,&quot;empty&quot;:&quot;&quot;,&quot;data-x&quot;:&quot;!&quot;,&quot;__proto__&quot;:&quot;safe&quot;}`,
    );
  });

  test("imported .whip components and request context", async () => {
    const child = generate(file([text(code("JSON.stringify($ctx.context)"))]), {
      name: "Child",
      id: "test/Child",
      filename: "Child.whip",
      dev: false,
    });
    const dir = writeModule(child, "Child");
    const parent = generate(
      file([el("main", { children: [call("Child")] })], {
        imports: [
          {
            kind: "Import",
            statement: code(`import Child from "./Child.whip"`),
            source: "./Child.whip",
            typeOnly: false,
            span: SPAN,
          },
        ],
      }),
      { name: "Parent", id: "test/Parent", filename: "Parent.whip", dev: false },
    );
    writeModule(parent, "Parent", dir);
    const component = await importComponent(dir, "Parent");
    expect(component.name).toBe("Parent");
    expect(await component.render({}, { context: { user: 1 } })).toBe(`<main>{&quot;user&quot;:1}</main>`);
  });

  test("calling something that is not a component fails with its name", async () => {
    const body = [{ kind: "Let", name: "Fake", value: code("{}"), span: SPAN } as const, call("Fake")];
    await expect(render(body)).rejects.toThrow("Fake is not a Whippet component");
  });
});

describe("dev mode", () => {
  test("adds source location comments", () => {
    const code1 = generate(file([ifNode([{ test: "true", children: [text("x")] }])]), {
      name: "T",
      id: "t",
      filename: "T.whip",
      dev: true,
    });
    expect(code1).toContain("// T.whip:1:1");
  });
});

describe("decision 0007", () => {
  const toggleOf = (className: string, expression: string) =>
    ({ kind: "ClassToggle", className, expression: code(expression), span: SPAN }) as const;

  test("§2: shorthand, then class value, then true toggles, without duplicates", async () => {
    const list = props(prop("v", "string"));
    const literal = el("a", {
      classes: ["card", "big"],
      attrs: [toggleOf("on", "true"), toggleOf("card", "true"), attr("class", "dark:bg-zinc-900 big bg-white/90")],
    });
    expect(await render([literal])).toBe(`<a class="card big dark:bg-zinc-900 bg-white/90 on"></a>`);
    const dynamic = el("a", {
      classes: ["card"],
      attrs: [toggleOf("on", "true"), toggleOf("off", "false"), attr("class", code("v"))],
    });
    expect(await render([dynamic], { v: "x card x" }, list)).toBe(`<a class="card x on"></a>`);
    const interpolated = el("a", {
      classes: ["a"],
      attrs: [toggleOf("c", "true"), attr("class", tpl("b ", code("v")))],
    });
    expect(await render([interpolated], { v: "a" }, list)).toBe(`<a class="a b c"></a>`);
  });

  test("§2: toggles render without a runtime call exactly as $w.classAttr does (decision 0810)", async () => {
    const list = props(prop("a", "boolean"), prop("b", "boolean"));
    const options = { name: "T", id: "t", filename: "T.whip", dev: false };
    const cases = [
      // Inlined: literal classes with distinct toggles, and a single toggle alone.
      { classes: ["card", "big"], toggles: [toggleOf("on", "a"), toggleOf("off", "b")], inline: true },
      { classes: [], toggles: [toggleOf("on", "a")], inline: true },
      // Left to the runtime: a toggle repeating a literal class, two toggles alone, and a repeated toggle.
      { classes: ["card"], toggles: [toggleOf("card", "a"), toggleOf("x", "b")], inline: false },
      { classes: [], toggles: [toggleOf("on", "a"), toggleOf("off", "b")], inline: false },
      { classes: ["card"], toggles: [toggleOf("x", "a"), toggleOf("x", "b")], inline: false },
    ];
    const expected = (classes: string[], toggles: { className: string; expression: { code: string } }[], v: object) => {
      const on = toggles.filter((item) => Reflect.get(v, item.expression.code) === true).map((item) => item.className);
      const names = [...new Set([...classes, ...on])];
      return names.length === 0 ? `<a></a>` : `<a class="${names.join(" ")}"></a>`;
    };
    for (const { classes, toggles, inline } of cases) {
      const element = el("a", { classes, attrs: toggles });
      expect(generate(file([element], { props: list }), options).includes("$w.classAttr")).toBe(!inline);
      for (const values of [
        { a: false, b: false },
        { a: true, b: false },
        { a: false, b: true },
        { a: true, b: true },
      ]) {
        expect(await render([element], values, list)).toBe(expected(classes, toggles, values));
      }
    }
  });

  test("§2: shorthand alone is unchanged, and literal duplicates are removed at compile time", async () => {
    expect(await render([el("p", { classes: ["x", "y"] })])).toBe(`<p class="x y"></p>`);
    const code1 = generate(file([el("p", { classes: ["x"], attrs: [attr("class", "x  y")] })]), {
      name: "T",
      id: "t",
      filename: "T.whip",
      dev: false,
    });
    expect(code1).toContain(`<p class=\\"x y\\"></p>`);
  });

  test("§2: the same order with a spread", async () => {
    const element = el("a", {
      classes: ["card"],
      attrs: [toggleOf("on", "true"), attr("class", "big card"), { kind: "Spread", expression: code("v"), span: SPAN }],
    });
    expect(await render([element], { v: { class: "spread on" } }, props(prop("v", "object")))).toBe(
      `<a class="card big spread on"></a>`,
    );
  });

  test("§6: @component defaults apply when the attribute is missing or undefined", async () => {
    const badge = local("Badge", `label: string, tone: "good" | "bad" = "good"`, [
      el("span", { attrs: [attr("class", code("tone"))], children: [text(code("label"))] }),
    ]);
    const body = [
      badge,
      call("Badge", [attr("label", "a")]),
      call("Badge", [attr("label", "b"), attr("tone", code("undefined"))]),
      call("Badge", [attr("label", "c"), attr("tone", "bad")]),
    ];
    expect(await render(body)).toBe(`<span class="good">a</span><span class="good">b</span><span class="bad">c</span>`);
  });
});
