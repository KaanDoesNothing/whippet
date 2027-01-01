import { describe, expect, test } from "bun:test";
import type { AttributeNode, Element, MarkupNode } from "../../src/compiler/ast";
import {
  describe as describeDiagnostic,
  diagnosticsOf,
  errors,
  first,
  parseOk,
  sliceOf,
  templateText,
} from "./helpers";

function attributes(source: string): AttributeNode[] {
  return [...first(source, "Element").attributes];
}

function onlyText(node: MarkupNode | undefined): string {
  expect(node?.kind).toBe("Text");
  return node?.kind === "Text" ? templateText(node.content) : "";
}

describe("elements", () => {
  test("tag with inline text", () => {
    const el = first("h2 Hello", "Element");
    expect(el.name).toBe("h2");
    expect(onlyText(el.children[0])).toBe("Hello");
    expect(el.children[0]?.kind === "Text" && el.children[0].source).toBe("inline");
  });

  test("class and id shorthand default to div", () => {
    const el = first(".card.big#main", "Element");
    expect([el.name, el.classes, el.id]).toEqual(["div", ["card", "big"], "main"]);
    expect(el.nameSpan.start.column).toBe(1);
  });

  test("custom elements and hyphenated names", () => {
    expect(first("my-widget", "Element").name).toBe("my-widget");
  });

  test("the parenthesis must touch the name", () => {
    expect(onlyText(first("p (note)", "Element").children[0])).toBe("(note)");
    const attrs = attributes("p(note)");
    expect(attrs).toMatchObject([{ kind: "Attribute", name: "note", value: null }]);
  });

  test("nested children and sibling structure", () => {
    const el = first("ul\n  li One\n  li\n    b Two\nfooter", "Element");
    expect(el.children.map((c) => c.kind)).toEqual(["Element", "Element"]);
    const second = el.children[1];
    expect(second?.kind === "Element" && second.children[0]?.kind).toBe("Element");
    expect(el.span.end.line).toBe(4);
  });

  test("components take attributes, default content and slots", () => {
    const call = first('Card(title={t})\n  p Body\n  @slot footer\n    a(href="/") Home\n  | more', "ComponentCall");
    expect(call.name).toBe("Card");
    expect(call.children.map((c) => c.kind)).toEqual(["Element", "Text"]);
    expect(call.slots.map((s) => [s.name, s.children.length])).toEqual([["footer", 1]]);
  });

  test("component inline text becomes default content", () => {
    expect(onlyText(first('Button(kind="x") Save', "ComponentCall").children[0])).toBe("Save");
  });

  test("comments are dropped anywhere in markup", () => {
    const file = parseOk("// top\np\n  // inside\n  span\n      // oddly indented comment\n");
    expect(file.body).toHaveLength(1);
    const p = file.body[0];
    expect(p?.kind === "Element" && p.children.length).toBe(1);
  });
});

describe("text", () => {
  test("interpolation and escapes", () => {
    const el = first("p Hi {user.name}, \\{not code} {a}!", "Element");
    expect(onlyText(el.children[0])).toBe("Hi {user.name}, {not code} {a}!");
  });

  test("literal HTML passes through as text", () => {
    expect(onlyText(first("p a <b>bold</b> word", "Element").children[0])).toBe("a <b>bold</b> word");
  });

  test("a closing brace alone is text", () => {
    expect(onlyText(first("p a } b", "Element").children[0])).toBe("a } b");
  });

  test("pipe lines", () => {
    const el = first("label\n  | Email\n  |no space\n  |\n  input", "Element");
    expect(el.children.map((c) => (c.kind === "Text" ? `${c.source}:${templateText(c.content)}` : c.kind))).toEqual([
      "pipe:Email",
      "pipe:no space",
      "pipe:",
      "Element",
    ]);
  });

  test("text blocks keep extra indentation and treat // as text", () => {
    const source = "p.\n  First line {x}\n\n    indented\n  // not a comment\ndiv";
    const file = parseOk(source);
    const p = file.body[0];
    expect(p?.kind).toBe("Element");
    if (p?.kind !== "Element") return;
    expect(p.children.map((c) => (c.kind === "Text" ? `${c.source}:${templateText(c.content)}` : c.kind))).toEqual([
      "block:First line {x}",
      "block:  indented",
      "block:// not a comment",
    ]);
    expect(file.body[1]?.kind).toBe("Element");
  });

  test("text blocks after classes and attributes", () => {
    expect(first("p.lead.\n  Hello", "Element").classes).toEqual(["lead"]);
    const el = first('script(type="text/plain").\n  a {b}', "Element");
    expect(el.children).toHaveLength(1);
    expect(first("Note.\n  Hi", "ComponentCall").children).toHaveLength(1);
  });
});

describe("attributes", () => {
  test("every attribute form", () => {
    const source =
      'a(href="/x" title={t} {name} {...rest} .on={active} style:height={h} style:width="{w}px" ' +
      "on:click.prevent={go(); n = 1} bind:value={q} required data-x='y')";
    expect(
      attributes(source).map((a) => {
        switch (a.kind) {
          case "Attribute":
            return `attr ${a.name}=${a.value === null ? "true" : a.value.kind === "Code" ? `{${a.value.code}}` : templateText(a.value)}`;
          case "Spread":
            return `spread ${a.expression.code}`;
          case "ClassToggle":
            return `class ${a.className} ${a.expression.code}`;
          case "StyleProperty":
            return `style ${a.property} ${a.value.kind === "Code" ? a.value.code : templateText(a.value)}`;
          case "EventHandler":
            return `on ${a.event} [${a.modifiers.join(",")}] ${a.handler.code}`;
          case "Binding":
            return `bind ${a.property} ${a.target.code}`;
        }
      }),
    ).toEqual([
      "attr href=/x",
      "attr title={t}",
      "attr name={name}",
      "spread rest",
      "class on active",
      "style height h",
      "style width {w}px",
      "on click [prevent] go(); n = 1",
      "bind value q",
      "attr required=true",
      "attr data-x=y",
    ]);
  });

  test("timing modifiers join the modifier before them", () => {
    const [handler] = attributes("input(on:input.debounce.300ms.stop={f()})");
    expect(handler).toMatchObject({ kind: "EventHandler", event: "input", modifiers: ["debounce.300ms", "stop"] });
  });

  test("multi-line attribute lists with comments, then inline text", () => {
    const source = 'button.menu(\n  type="button"\n  // why\n  on:click={open = !open}\n) Menu';
    const el = first(source, "Element");
    expect(el.attributes.map((a) => a.kind)).toEqual(["Attribute", "EventHandler"]);
    expect(onlyText(el.children[0])).toBe("Menu");
  });

  test("lines after a multi-line list are parsed normally", () => {
    const file = parseOk('a(\n  x="1"\n)\n  span inner\np after');
    expect(file.body.map((n) => n.kind)).toEqual(["Element", "Element"]);
    const a = file.body[0];
    expect(a?.kind === "Element" && a.children.length).toBe(1);
  });

  test("brackets in strings and code do not end the list", () => {
    const source = 'p(title="a ) b" x={f(")")} y={/\\)/.test(s)} z={`${")"}`})';
    expect(attributes(source)).toHaveLength(4);
  });

  test("expression spans point into the file", () => {
    const source = "p(title={user.name})";
    const [attr] = attributes(source);
    expect(attr?.kind === "Attribute" && attr.value?.kind === "Code" && sliceOf(source, attr.value)).toBe("user.name");
  });

  test("bare attributes and aria", () => {
    expect(attributes("input(required autofocus aria-hidden)").map((a) => a.kind === "Attribute" && a.value)).toEqual([
      null,
      null,
      null,
    ]);
  });

  test("an empty list is fine", () => {
    expect(attributes("p()")).toEqual([]);
  });
});

describe("element errors", () => {
  test("unexpected characters", () => {
    expect(errors("<br>")).toEqual(["WHIP2003 1:1"]);
    // `{x}` is a tag chosen when rendering (decision 0673); empty braces are not.
    expect(errors("{}")).toEqual(["WHIP2003 1:1"]);
    expect(errors("1abc\n  p")).toEqual(["WHIP2003 1:1"]);
    expect(errors("p!x")).toEqual(["WHIP2003 1:2"]);
  });

  test("shorthand problems", () => {
    expect(errors("p.")).toEqual([]);
    expect(errors("p. Hello")).toEqual(["WHIP2003 1:2"]);
    expect(errors("p#")).toEqual(["WHIP2003 1:2"]);
    expect(errors("p#a#b")).toEqual(["WHIP2003 1:4"]);
    expect(errors("Card.big")).toEqual(["WHIP2003 1:5"]);
    expect(errors("Card#x")).toEqual(["WHIP2003 1:5"]);
  });

  test("a list left open names its `(`, not the next element (decision 0901)", () => {
    const [diagnostic, ...rest] = diagnosticsOf('section\n  p(class="a" {name}\n  div(onclick="x") hi\n  span(a=b)');
    expect(diagnostic).toMatchObject({
      code: "WHIP2004",
      message:
        "The `(` of line 2 is still open, so line 3 was read as more attributes: Separate attributes with a space.",
      span: { start: { line: 2, column: 4 }, end: { line: 2, column: 5 } },
      suggestion: "Close the list with `)` where its attributes end on line 2.",
    });
    // The errors that only follow from it are dropped; the next element's own errors are kept.
    expect(rest.map(describeDiagnostic)).toEqual(["WHIP2004 4:8"]);
    // A deeper continuation line is a deliberate multi-line list: its error stays where it is.
    expect(errors('p(class="a"\n  title="b"c="d")')).toEqual(["WHIP2004 2:12"]);
    // On the `(`'s own line nothing changes.
    expect(errors('a(x="1"y="2")')).toEqual(["WHIP2004 1:8"]);
  });

  test("attribute problems", () => {
    expect(errors("a(href=x)")).toEqual(["WHIP2004 1:3"]);
    expect(errors("a(href=)")).toEqual(["WHIP2004 1:3"]);
    expect(errors('a(href = "x")')).toEqual(["WHIP2004 1:7"]);
    expect(errors('a(x="1", y="2")')).toEqual(["WHIP2004 1:8"]);
    expect(errors('a(x="1"y="2")')).toEqual(["WHIP2004 1:8"]);
    expect(errors("a(!x)")).toEqual(["WHIP2004 1:3"]);
    expect(errors("a({a + b})")).toEqual(["WHIP2004 1:3"]);
    expect(errors("a(.a)")).toEqual(["WHIP2004 1:3"]);
    expect(errors('a(.a="x")')).toEqual(["WHIP2004 1:3"]);
    expect(errors("a(.1a={x})")).toEqual(["WHIP2004 1:3"]);
    expect(errors('a(on:click="go()")')).toEqual(["WHIP2004 1:3"]);
    expect(errors("a(on:={x})")).toEqual(["WHIP2004 1:3"]);
    expect(errors("a(on:click.!={x})")).toEqual(["WHIP2004 1:3"]);
    expect(errors("a(bind:={x})")).toEqual(["WHIP2004 1:3"]);
    expect(errors("a(bind:value)")).toEqual(["WHIP2004 1:3"]);
    expect(errors("a(style:={x})")).toEqual(["WHIP2004 1:3"]);
    expect(errors("a(style:color)")).toEqual(["WHIP2004 1:3"]);
    expect(errors("a(x:y:-={1})")).toEqual([]);
    expect(errors("a(-x)")).toEqual(["WHIP2004 1:3"]);
  });

  test("unclosed brackets and quotes", () => {
    expect(errors('a(href="x"\np')).toEqual(["WHIP1004 1:2"]);
    expect(errors('a(title="x)')).toEqual(["WHIP1004 1:9"]);
    expect(errors("h1 Hello {name")).toEqual(["WHIP1004 1:10"]);
    expect(errors('a(title="{x")')).toEqual(["WHIP1004 1:10"]);
  });

  test("invalid expressions inside attributes and text", () => {
    expect(errors("p(a={b +})\n  span {c.}")).toEqual(["WHIP2005 1:9", "WHIP2005 2:11"]);
    expect(errors("p {}")).toEqual(["WHIP2005 1:3"]);
    expect(errors("p(on:click={})")).toEqual(["WHIP2005 1:13"]);
    expect(errors("p({...})")).toEqual(["WHIP2005 1:7"]);
  });

  test("pipe lines take no children", () => {
    expect(errors("| a\n  | b")).toEqual(["WHIP1003 2:1"]);
  });
});

test("elements stay plain data", () => {
  const el: Element = first("p", "Element");
  expect(JSON.parse(JSON.stringify(el))).toEqual(el);
});
