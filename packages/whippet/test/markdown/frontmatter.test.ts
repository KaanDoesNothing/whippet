/**
 * YAML frontmatter: parsing with Bun.YAML, the `imports` map, the `frontmatter` export and WHIP6001/6002.
 */
import { describe, expect, test } from "bun:test";
import { literal, LiteralError } from "../../src/compiler/markdown/literal";
import { compileMd, renderMd, where } from "./load";

describe("frontmatter", () => {
  test("a file without frontmatter has an empty one", () => {
    const result = compileMd("# Hi\n");
    expect(result.frontmatter).toEqual({});
    expect(result.diagnostics).toEqual([]);
  });

  test("YAML values become the frontmatter and the module export", async () => {
    const source =
      '---\ntitle: "Hello: world"\ndate: 2026-01-02\ntags: [a, b]\nn: .inf\nnested:\n  ok: true\n---\n# Hi\n';
    const { module, result } = await renderMd(source);
    const expected = {
      title: "Hello: world",
      date: "2026-01-02",
      tags: ["a", "b"],
      n: Number.POSITIVE_INFINITY,
      nested: { ok: true },
    };
    expect(result.frontmatter).toEqual(expected);
    expect(module.frontmatter).toEqual(expected);
  });

  test("an empty frontmatter, or one holding only comments, is empty", () => {
    expect(compileMd("---\n---\nText\n").frontmatter).toEqual({});
    expect(compileMd("---\n# just a comment\n---\nText\n").frontmatter).toEqual({});
  });

  test("the body after the frontmatter is rendered, the frontmatter is not", async () => {
    const { html } = await renderMd("---\ntitle: Secret\n---\nBody\n");
    expect(html).toBe("<p>Body</p>\n");
  });

  test("`---` that is not on the first line is a thematic break", async () => {
    const { html, result } = await renderMd("Text\n\n---\n\nMore\n");
    expect(result.frontmatter).toEqual({});
    expect(html).toBe("<p>Text</p>\n<hr>\n<p>More</p>\n");
  });

  test("`...` also closes the frontmatter, and a BOM before it is ignored", () => {
    expect(compileMd("---\na: 1\n...\nx\n").frontmatter).toEqual({ a: 1 });
    expect(compileMd("﻿---\na: 2\n---\nx\n").frontmatter).toEqual({ a: 2 });
  });

  test("strings that look like code stay data", async () => {
    const title = '"; globalThis.pwned = true; "</script>`${x}`';
    const { module } = await renderMd(`---\ntitle: ${JSON.stringify(title)}\n__proto__:\n  polluted: true\n---\nx\n`);
    expect(module.frontmatter.title).toBe(title);
    expect(Object.getPrototypeOf(module.frontmatter)).toBe(Object.prototype);
    expect(Object.hasOwn(module.frontmatter, "__proto__")).toBe(true);
    expect("pwned" in globalThis).toBe(false);
  });

  test("an unclosed frontmatter is WHIP6001 on its first line", () => {
    const result = compileMd("---\ntitle: Hi\n# Body\n");
    expect(where(result)).toEqual(["WHIP6001 1:1"]);
    expect(result.code).toBe("");
  });

  test("invalid YAML is WHIP6001 on the line the parser could not get past", () => {
    const result = compileMd("---\ntitle: Hi\nlist: [a, b\nother: x\n---\nBody\n");
    expect(where(result)).toEqual(["WHIP6001 3:1"]);
    expect(result.diagnostics[0]?.message).toStartWith("The frontmatter is not valid YAML:");
  });

  test("a tab in the indentation is reported on its line", () => {
    const result = compileMd("---\na: 1\nb:\n\t- x\n---\n");
    expect(where(result)).toEqual(["WHIP6001 4:2"]);
  });

  test("frontmatter that is not a mapping is WHIP6001", () => {
    expect(where(compileMd("---\n- a\n- b\n---\n"))).toEqual(["WHIP6001 1:1"]);
    expect(where(compileMd("---\njust text\n---\n"))).toEqual(["WHIP6001 1:1"]);
  });

  test("an alias to a mapping that contains it is WHIP6001", () => {
    const result = compileMd("---\na: &x\n  self: *x\n---\n");
    expect(where(result)).toEqual(["WHIP6001 1:1"]);
    expect(result.diagnostics[0]?.message).toContain("alias");
  });

  test("a shared alias without a cycle is copied", () => {
    expect(compileMd("---\na: &x { b: 1 }\nc: *x\n---\n").frontmatter).toEqual({ a: { b: 1 }, c: { b: 1 } });
  });
});

describe("imports", () => {
  test("`imports` is not part of the frontmatter", () => {
    const result = compileMd("---\ntitle: T\nimports:\n  Callout: ./Callout.whip\n---\n::Callout\n");
    expect(result.frontmatter).toEqual({ title: "T" });
    expect(result.code).toContain('import Callout from "./Callout.whip";');
  });

  test("`imports` that is not a mapping is WHIP6002", () => {
    expect(where(compileMd("---\nimports: [a]\n---\n"))).toEqual(["WHIP6002 2:1"]);
  });

  test("a name that is not a component name is WHIP6002 on its line", () => {
    const result = compileMd("---\ntitle: T\nimports:\n  Good: ./Good.whip\n  bad: ./bad.whip\n---\n");
    expect(where(result)).toEqual(["WHIP6002 5:3"]);
    expect(result.diagnostics[0]?.suggestion).toContain("capital letter");
  });

  test("an import without a path is WHIP6002", () => {
    expect(where(compileMd("---\nimports:\n  Card:\n---\n"))).toEqual(["WHIP6002 3:3"]);
    expect(where(compileMd('---\nimports:\n  Card: ""\n---\n'))).toEqual(["WHIP6002 3:3"]);
  });

  test("a quoted key is found for the position", () => {
    expect(where(compileMd('---\nimports:\n  "card": ./c.whip\n---\n'))).toEqual(["WHIP6002 3:3"]);
  });

  test("a key the position search cannot find falls back to the `imports` line", () => {
    // Flow style puts the key on the `imports:` line itself.
    expect(where(compileMd("---\nimports: { bad: ./b.whip }\n---\n"))).toEqual(["WHIP6002 2:1"]);
  });
});

describe("literal", () => {
  test("writes numbers YAML can produce that JSON cannot", () => {
    expect(literal([Number.NaN, Number.NEGATIVE_INFINITY, -0, 1.5])).toBe("[NaN, -Infinity, -0, 1.5]");
  });

  test("writes dates, empty objects and odd keys", () => {
    expect(literal({ d: new Date("2026-01-02T00:00:00Z"), e: {}, "a-b": null })).toBe(
      '{ d: new Date("2026-01-02T00:00:00.000Z"), e: {}, "a-b": null }',
    );
  });

  test("refuses values YAML cannot produce", () => {
    expect(() => literal(() => 1)).toThrow(LiteralError);
    expect(() => literal(Symbol("x"))).toThrow(LiteralError);
  });
});
