import { describe, expect, test } from "bun:test";
import type { AttributeNode, MarkupNode } from "../../src/compiler/ast";
import { analyze } from "../../src/compiler/analyze";
import { at, attr, call, code, el, file, SPAN, text, tpl } from "./build";

const codes = (body: MarkupNode[], source = "") => analyze(file(body), source).map((d) => d.code);
const onA = (attributes: AttributeNode[]) => codes([el("a", { attrs: attributes })]);

describe("client features (milestone 6)", () => {
  test("sections are accepted", () => {
    const diagnostics = analyze(
      file([], {
        server: { kind: "ServerSection", declarations: [], span: at(10, 20) },
        client: { kind: "ClientSection", states: [], stores: [], fetches: [], span: at(30, 40) },
        style: { kind: "StyleSection", lang: "css", scoped: false, source: code(".a{}"), span: at(50, 60) },
      }),
      "",
    );
    expect(diagnostics).toEqual([]);
  });

  test("on:, bind:, show and dialog(modal)", () => {
    expect(
      onA([
        { kind: "EventHandler", event: "click", modifiers: [], handler: code("x()"), span: SPAN },
        { kind: "Binding", property: "value", target: code("q"), span: SPAN },
        attr("show", code("open")),
      ]),
    ).toEqual(["WHIP3011"]);
    expect(codes([el("dialog", { attrs: [attr("modal")] })])).toEqual([]);
    expect(codes([el("dialog", { attrs: [attr("modal", code("x"))] })])).toEqual(["WHIP2004"]);
    expect(codes([el("div", { attrs: [attr("modal")] })])).toEqual([]);
    expect(codes([el("div", { attrs: [attr("show")] })])).toEqual(["WHIP2004"]);
  });

  test("pending() outside a live component, with its exact position", () => {
    const source = `button(disabled={pending(save)})`;
    const expression = code("pending(save)", 17);
    const diagnostics = analyze(file([el("button", { attrs: [attr("disabled", expression)] })]), source);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.code).toBe("WHIP3013");
    expect(diagnostics[0]?.message).toBe("`pending()` is only available in live components, which have `@server`.");
    expect(diagnostics[0]?.span.start).toEqual({ offset: 17, line: 1, column: 18 });
    expect(diagnostics[0]?.span.end.offset).toBe(24);
  });

  test("pending in strings, comments and member calls is ignored", () => {
    expect(codes([text(code(`"pending()" + x.pending() + y /* pending() */`))])).toEqual([]);
  });

  test("pending() inside every kind of node", () => {
    const p = () => code("pending()");
    const nodes: MarkupNode[] = [
      { kind: "RawHtml", expression: p(), span: SPAN },
      {
        kind: "If",
        branches: [
          { test: p(), children: [], span: SPAN },
          { test: null, children: [], span: SPAN },
        ],
        span: SPAN,
      },
      { kind: "For", item: code("x"), index: null, iterable: p(), key: null, children: [], empty: [], span: SPAN },
      {
        kind: "Match",
        subject: p(),
        cases: [{ test: code("1"), children: [], span: SPAN }],
        defaultCase: [],
        span: SPAN,
      },
      { kind: "Let", name: "x", value: p(), span: SPAN },
      call("C", [attr("a", p()), { kind: "Spread", expression: p(), span: SPAN }], [], [{ name: "s", children: [] }]),
      el("a", {
        attrs: [
          { kind: "ClassToggle", className: "x", expression: p(), span: SPAN },
          { kind: "StyleProperty", property: "x", value: tpl(p()), span: SPAN },
        ],
      }),
    ];
    expect(codes(nodes)).toHaveLength(9);
  });
});

describe("dynamic code contexts (WHIP4001)", () => {
  test("dynamic on* and srcdoc attributes", () => {
    expect(onA([attr("onclick", code("x"))])).toEqual(["WHIP4001"]);
    expect(onA([attr("onClick", tpl("go(", code("x"), ")"))])).toEqual(["WHIP4001"]);
    expect(codes([el("iframe", { attrs: [attr("srcdoc", code("x"))] })])).toEqual(["WHIP4001"]);
  });

  test("literal on* and srcdoc are allowed", () => {
    expect(onA([attr("onclick", "go()")])).toEqual([]);
    expect(codes([el("iframe", { attrs: [attr("srcdoc", "<p>x</p>")] })])).toEqual([]);
  });

  test("suggestions name the right fix", () => {
    const [handler] = analyze(file([el("a", { attrs: [attr("onclick", code("x"))] })]), "");
    expect(handler?.suggestion).toBe("Use on:click={...} to call an action of a live component.");
    const [srcdoc] = analyze(file([el("iframe", { attrs: [attr("srcdoc", code("x"))] })]), "");
    expect(srcdoc?.suggestion).toBe("Write the value as literal text.");
  });

  test("dynamic content in script and style, also inside control flow", () => {
    expect(codes([el("script", { children: [text("let a = ", code("x"))] })])).toEqual(["WHIP4001"]);
    expect(
      codes([
        el("style", {
          children: [
            { kind: "If", branches: [{ test: code("x"), children: [text(code("y"))], span: SPAN }], span: SPAN },
          ],
        }),
      ]),
    ).toEqual(["WHIP4001"]);
    expect(
      codes([
        el("script", {
          children: [
            { kind: "RawHtml", expression: code("x"), span: SPAN },
            call("C"),
            { kind: "Children", span: SPAN },
            { kind: "Render", name: "x", span: SPAN },
          ],
        }),
      ]),
    ).toEqual(["WHIP4001", "WHIP4001", "WHIP4001", "WHIP4001"]);
  });

  test("static script content is allowed", () => {
    expect(codes([el("script", { children: [text("console.log(1)")] })])).toEqual([]);
  });
});

describe("other checks", () => {
  test("duplicate attributes (WHIP3001)", () => {
    expect(onA([attr("href", "/a"), attr("HREF", "/b")])).toEqual(["WHIP3001"]);
    expect(onA([attr("class", "a"), attr("class", "b")])).toEqual(["WHIP3001"]);
    expect(codes([el("a", { id: "x", attrs: [attr("id", "y")] })])).toEqual(["WHIP3001"]);
    const toggle = { kind: "ClassToggle", className: "on", expression: code("x"), span: SPAN } as const;
    expect(onA([toggle, toggle])).toEqual(["WHIP3001"]);
    const style = { kind: "StyleProperty", property: "color", value: tpl("red"), span: SPAN } as const;
    expect(onA([style, style])).toEqual(["WHIP3001"]);
    expect(codes([el("a", { classes: ["x"], attrs: [attr("class", "y"), attr("style", "a: b")] })])).toEqual([]);
  });

  test("content in a void element (WHIP3004)", () => {
    expect(codes([el("input", { children: [text("x")] })])).toEqual(["WHIP3004"]);
  });

  test("invalid style property names and class/style on components (WHIP2004)", () => {
    expect(onA([{ kind: "StyleProperty", property: "a;b", value: tpl("x"), span: SPAN }])).toEqual(["WHIP2004"]);
    expect(
      codes([
        call("C", [
          { kind: "ClassToggle", className: "x", expression: code("y"), span: SPAN },
          { kind: "StyleProperty", property: "x", value: tpl("y"), span: SPAN },
          // Handlers on a call are forwarded to the component (decision 0671).
          { kind: "EventHandler", event: "click", modifiers: [], handler: code("x()"), span: SPAN },
        ]),
      ]),
    ).toEqual(["WHIP2004", "WHIP2004"]);
  });

  test("invalid local component parameters (WHIP2008)", () => {
    const source = "@component Card({ a }: P)";
    const diagnostics = analyze(
      file([{ kind: "LocalComponent", name: "Card", params: code("{ a }: P", 16), children: [], span: SPAN }]),
      source,
    );
    expect(diagnostics.map((d) => [d.code, d.span.start.column])).toEqual([["WHIP2008", 17]]);
  });

  test("results are sorted by position", () => {
    const diagnostics = analyze(
      file(
        [
          el("a", { attrs: [{ ...attr("onclick", code("x")), span: at(20, 25) }] }),
          el("dialog", { attrs: [{ ...attr("modal", code("x")), span: at(5, 10) }] }),
        ],
        {},
      ),
      "",
    );
    expect(diagnostics.map((d) => d.span.start.offset)).toEqual([5, 20]);
  });
});

describe("class: attributes (WHIP3031, decision 0591)", () => {
  test("warn with the .name={...} toggle as the suggestion, on elements and components", () => {
    const [warning] = analyze(file([el("a", { attrs: [attr("class:active", code("on"))] })]), "");
    expect(warning?.code).toBe("WHIP3031");
    expect(warning?.severity).toBe("warning");
    expect(warning?.suggestion).toBe('Write .active={...} to add the class "active" while the value is true.');
    expect(codes([call("C", [attr("class:is-open", code("x"))])])).toEqual(["WHIP3031"]);
  });

  test("leave class, .name={...} and other colon attributes alone", () => {
    const toggle = { kind: "ClassToggle", className: "active", expression: code("on"), span: SPAN } as const;
    expect(onA([attr("class", "a"), toggle, attr("xlink:href", "#i"), attr("classy", "x")])).toEqual([]);
  });

  test("the file still compiles, so the warning does not block a build", async () => {
    const { compile } = await import("../../src/compiler/index");
    const result = compile("a(class:active={true}) x\n", { filename: "A.whip", id: "A" });
    expect(result.diagnostics.map((d) => `${d.code} ${d.severity}`)).toEqual(["WHIP3031 warning"]);
    expect(result.code).not.toBe("");
  });
});
