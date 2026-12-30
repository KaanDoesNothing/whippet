/**
 * `@markdown` blocks in `.whip` files (decision 0162): parsing like a text block, compile-time rendering,
 * escaped interpolation, placeholders that cannot be forged, and expressions refused in URL positions.
 */
import { describe, expect, test } from "bun:test";
import { compile, parse } from "../../src/compiler/index";
import { markdownBlocks } from "../../src/compiler/markdown/template-block";
import { importComponent, writeModule } from "../codegen/load";

function codes(source: string): string[] {
  return compile(source, { filename: "Test.whip", id: "Test" }).diagnostics.map(
    (d) => `${d.code} ${String(d.span.start.line)}:${String(d.span.start.column)}`,
  );
}

async function render(
  source: string,
  props: Record<string, unknown> = {},
  highlight?: (code: string, lang: string) => string,
): Promise<string> {
  const { code, diagnostics } = compile(source, {
    filename: "Test.whip",
    id: "Test",
    ...(highlight === undefined ? {} : { markdown: { highlight } }),
  });
  expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  const component = await importComponent(writeModule(code, "Test"), "Test");
  return component.render(props, { context: {} });
}

const PROPS = "@props\n  name: string\n\n";

describe("parsing", () => {
  test("keeps blank lines and extra indentation, joins lines with line breaks", () => {
    const { file, diagnostics } = parse(
      "section\n  @markdown\n    # Hi {name}\n\n\n    - a\n      - b\n  p after",
      "T.whip",
    );
    expect(diagnostics).toEqual([]);
    const [block] = markdownBlocks(file.body);
    const parts = block?.content.parts.map((part) => (typeof part === "string" ? part : `{${part.code}}`));
    expect(parts).toEqual(["# Hi ", "{name}", "\n\n\n- a\n  - b"]);
  });

  test("an argument and an empty block are errors", () => {
    expect(codes("@markdown # Hi")).toEqual(["WHIP2010 1:1", "WHIP2011 1:11"]);
  });

  test("`//` lines are Markdown text, not comments, and `\\{` is a literal brace", async () => {
    expect(await render("@markdown\n  // not a comment \\{x}")).toBe("<p>// not a comment {x}</p>\n");
  });

  test("blocks are found inside every kind of markup", () => {
    const source = [
      "@if a",
      "  @markdown",
      "    a",
      "@for x in xs",
      "  @markdown",
      "    b",
      "@empty",
      "  @markdown",
      "    c",
      "@match a",
      "  @case 1",
      "    @markdown",
      "      d",
      "  @default",
      "    @markdown",
      "      e",
      "@component Box()",
      "  @markdown",
      "    f",
      "Box",
      "  @markdown",
      "    g",
      "  @slot side",
      "    @markdown",
      "      h",
    ].join("\n");
    expect(markdownBlocks(parse(source, "T.whip").file.body)).toHaveLength(8);
  });
});

describe("rendering", () => {
  test("Markdown renders at compile time and values are escaped at render time", async () => {
    const html = await render(`${PROPS}@markdown\n  # Hello {name}\n\n  This is **bold**, {name}.`, {
      name: "<b>&",
    });
    expect(html).toBe(
      '<h1 id="hello">Hello &lt;b&gt;&amp;</h1>\n<p>This is <strong>bold</strong>, &lt;b&gt;&amp;.</p>\n',
    );
  });

  test("a value is never parsed as Markdown", async () => {
    expect(await render(`${PROPS}@markdown\n  {name}`, { name: "**x** [a](javascript:alert(1))" })).toBe(
      "<p>**x** [a](javascript:alert(1))</p>\n",
    );
  });

  test("raw HTML in the block is shown as text", async () => {
    expect(await render("@markdown\n  <script>alert(1)</script>")).toBe(
      "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>\n",
    );
  });

  test("alt text and titles may hold escaped values", async () => {
    const html = await render(`${PROPS}@markdown\n  ![{name}](/a.png "by {name}")`, { name: '"><x' });
    expect(html).toBe('<p><img src="/a.png" alt="&quot;&gt;&lt;x" title="by &quot;&gt;&lt;x"></p>\n');
  });

  test("code blocks go through the highlighter, with values escaped inside", async () => {
    const highlight = (code: string, lang: string): string => `<pre data-lang="${lang}">${code}</pre>`;
    const html = await render(`${PROPS}@markdown\n  \`\`\`ts\n  let a = "{name}";\n  \`\`\``, { name: "<" }, highlight);
    expect(html).toBe('<pre data-lang="ts">let a = "&lt;";\n</pre>');
  });

  test("works next to elements and text", async () => {
    expect(await render(`${PROPS}div\n  p Before\n  @markdown\n    *{name}*\n  p After`, { name: "x" })).toBe(
      "<div><p>Before</p><p><em>x</em></p>\n<p>After</p></div>",
    );
  });
});

describe("security", () => {
  test("an expression in a link URL is WHIP6008", () => {
    expect(codes(`${PROPS}@markdown\n  [home]({name})`)).toEqual(["WHIP6008 5:10"]);
    expect(codes(`${PROPS}@markdown\n  [home](/users/{name})`)).toEqual(["WHIP6008 5:17"]);
    expect(codes(`${PROPS}@markdown\n  ![a]({name})`)).toEqual(["WHIP6008 5:8"]);
    expect(codes(`${PROPS}@markdown\n  <https://example.com/{name}>`)).toEqual(["WHIP6008 5:24"]);
  });

  test("an expression in a code fence's language or a blocked URL is WHIP6008", () => {
    expect(codes(`${PROPS}@markdown\n  \`\`\`{name}\n  x\n  \`\`\``)).toEqual(["WHIP6008 5:6"]);
    expect(codes(`${PROPS}@markdown\n  [x](javascript:{name})`)).toEqual(["WHIP6007 4:1", "WHIP6008 5:18"]);
  });

  test("private-use characters in the template cannot forge a placeholder", async () => {
    // U+E000 to U+E00A are the first placeholder alphabet; with them in the file, another one is chosen.
    const forged = "\uE000\uE001\uE000";
    const html = await render(`${PROPS}@markdown\n  ${forged} and {name}`, { name: "v" });
    expect(html).toBe(`<p>${forged} and v</p>\n`);
  });

  test("a value that looks like a placeholder stays text", async () => {
    expect(await render(`${PROPS}@markdown\n  {name}`, { name: "\uE000\uE001\uE000" })).toBe(
      "<p>\uE000\uE001\uE000</p>\n",
    );
  });
});
