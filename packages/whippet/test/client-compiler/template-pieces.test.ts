/**
 * The pieces of the block helpers (decision 0682): a client module imports `whippet:template-tag` and
 * `whippet:template-spread` only when one of its blocks needs them, and the helpers render as the server does.
 */
import { describe, expect, test } from "bun:test";
import * as $w from "../../src/client/template";
import { joinRuntime } from "../../src/client/template-spread";
import * as $wt from "../../src/client/template-tag";
import { compile } from "../../src/compiler/index";
import { attrs, spread } from "../../src/server/attributes";
import { forward } from "../../src/server/forward";

function client(markup: string): string {
  const source = `@client\n  state open = true\n  state extra = { title: "t" }\n\n@if open\n${markup}`;
  const { client: code, diagnostics } = compile(source, { filename: "Pieces.whip", id: "test/Pieces" });
  expect(diagnostics).toEqual([]);
  return code ?? "";
}

describe("a client module imports the pieces its blocks use", () => {
  test("a block without a dynamic tag or a spread imports only the block helpers", () => {
    const code = client("  p(on:click={open = false}) text\n");
    expect(code).toContain('import * as $w from "whippet:template";');
    expect(code).not.toContain("whippet:template-tag");
    expect(code).not.toContain("whippet:template-spread");
  });

  test("a dynamic tag checks its name with the tag piece", () => {
    const code = client('  {"a"}(href="/x") link\n');
    expect(code).toContain('import * as $wt from "whippet:template-tag";');
    expect(code).toContain('$wt.tag(("a"))');
    expect(code).toContain("if (!$wt.isVoid($t");
    expect(code).not.toContain("whippet:template-spread");
  });

  test("a dynamic tag reads client state through the scope (decision 0683)", () => {
    const source = `@client
  state open = true
  state el = "section"

@if open
  {el}(title="x") text
`;
    const { client: code, code: server, diagnostics } = compile(source, { filename: "Tag.whip", id: "test/Tag" });
    expect(diagnostics).toEqual([]);
    expect(code).toContain("$wt.tag(($$s.state.el))");
    expect(code).not.toContain("$wt.tag((el))");
    // The server renders the block first, with the initial client values.
    expect(server).toContain("$w.tag((el))");
  });

  test("a spread joins runtime attributes with the spread piece", () => {
    const code = client("  p({...extra} on:click={open = false}) text\n");
    expect(code).toContain('import { joinRuntime as $wj } from "whippet:template-spread";');
    expect(code).toContain("$w.attrs([$w.spread(($$s.state.extra), $$p), ");
    expect(code).toContain("]], $wj)");
    expect(code).not.toContain("whippet:template-tag");
  });

  test("the server's own code keeps the helpers of its runtime", () => {
    const { code } = compile('@props\n  as: string\n\n{as}(title="x" {...{ id: "y" }}) z\n', {
      filename: "Server.whip",
      id: "test/Server",
    });
    expect(code).toContain("$w.tag((as))");
    expect(code).toContain("$$p)]) + ");
    expect(code).not.toContain("$wt");
    expect(code).not.toContain("$wj");
  });
});

describe("the pieces render as the server does", () => {
  test("attrs with the spread piece joins runtime attributes exactly as the server's attrs", () => {
    const cases = [
      [spread({ "data-w-on": '[{"event":"click","fn":1}]' }), ["data-w-on", '[{"event":"input","fn":2}]']],
      [["data-w-bind", "value:a"], spread({ "data-w-bind": "value:b", title: "t" })],
      [["data-w-cap", '{"a":1}'], spread({ "data-w-cap": '{"b":2}' })],
      [spread({ "data-w-on": forward([{ event: "click", modifiers: [], fn: 0 }], 0) }, 1)],
      [spread({ "data-w-bind": false })],
    ] as const;
    for (const entries of cases) {
      expect($w.attrs(entries, joinRuntime)).toBe(attrs(entries));
    }
  });

  test("without the spread piece, runtime attributes follow the usual rules", () => {
    expect($w.attrs([["data-w-bind", "value:a"], spread({ "data-w-bind": "value:b" })])).toBe(' data-w-bind="value:b"');
  });

  test("the tag piece checks names and void elements", () => {
    expect($wt.tag("A")).toBe("a");
    expect($wt.isVoid("img")).toBe(true);
    expect(() => $wt.tag("script")).toThrow(TypeError);
  });
});
