/**
 * `::Name(attrs)` component directives: rendering through real `.whip` components, children, nesting,
 * attribute syntax shared with templates, and the WHIP6003–6005 diagnostics with exact positions.
 */
import { describe, expect, test } from "bun:test";
import { compileMd, renderMd, where } from "./load";

const CALLOUT =
  '@props\n  tone: string = "info"\n  title: string = ""\n\naside(class="callout {tone}")\n  @if title\n    strong {title}\n  @children\n';
const BADGE = "@props\n  label: string\n  count: number = 0\n\nspan.badge {label}: {count}\n";
const FILES = { "Callout.whip": CALLOUT, "Badge.whip": BADGE };
const IMPORTS = "---\ntags: [a, b, c]\nimports:\n  Callout: ./Callout.whip\n  Badge: ./Badge.whip\n---\n";

const render = async (body: string): Promise<string> => (await renderMd(IMPORTS + body, {}, FILES)).html;

describe("rendering", () => {
  test("a directive without attributes or children", async () => {
    expect(await render("Before\n\n::Callout\n\nAfter\n")).toBe(
      '<p>Before</p>\n<aside class="callout info"></aside><p>After</p>\n',
    );
  });

  test("attributes are props: text, templates, expressions using the frontmatter, and bare names", async () => {
    expect(await render('::Badge(label="Tags {frontmatter.tags[0]}" count={frontmatter.tags.length})\n')).toBe(
      '<span class="badge">Tags a: 3</span>',
    );
  });

  test("spread attributes and multi-line attribute lists", async () => {
    expect(await render('::Badge(\n  {...{ label: "x" }}\n  count={2}\n)\n')).toBe('<span class="badge">x: 2</span>');
  });

  test("indented Markdown below a directive is its children", async () => {
    expect(
      await render('::Callout(tone="warning" title="Careful")\n  Do **not** do this.\n\n  - really\n\nAfter\n'),
    ).toBe(
      '<aside class="callout warning"><strong>Careful</strong><p>Do <strong>not</strong> do this.</p>\n' +
        "<ul>\n<li>really</li>\n</ul>\n</aside><p>After</p>\n",
    );
  });

  test("`<!-- prettier-ignore -->` before a block directive is dropped", async () => {
    expect(await render("<!-- prettier-ignore -->\n::Callout\n  Kept indented.\n")).toBe(
      '<aside class="callout info"><p>Kept indented.</p>\n</aside>',
    );
  });

  test("directives nest", async () => {
    expect(await render('::Callout\n  ::Badge(label="in")\n  text\n')).toBe(
      '<aside class="callout info"><span class="badge">in: 0</span><p>text</p>\n</aside>',
    );
  });

  test("a directive ends the paragraph or list before it", async () => {
    expect(await render('- item\n::Badge(label="b")\nlazy?\n')).toBe(
      '<ul>\n<li>item</li>\n</ul>\n<span class="badge">b: 0</span><p>lazy?</p>\n',
    );
  });

  test("reference links work across directives", async () => {
    expect(await render('[home]\n\n::Badge(label="x")\n\n[home]: /home\n')).toBe(
      '<p><a href="/home">home</a></p>\n<span class="badge">x: 0</span>',
    );
  });

  test("headings in children are in the table of contents in document order", async () => {
    const { result } = await renderMd(IMPORTS + "## One\n\n::Callout\n  ## Two\n\n## Three\n\n## Two\n", {}, FILES);
    expect(result.headings.map((h) => h.id)).toEqual(["one", "two", "three", "two-1"]);
  });

  test("`::` lines inside fenced code are code", async () => {
    expect(await render("```\n::Callout\n```\n")).toBe("<pre><code>::Callout\n</code></pre>\n");
  });

  test("`::` indented four spaces is indented code", async () => {
    expect(await render("    ::Callout\n")).toBe("<pre><code>::Callout\n</code></pre>\n");
  });

  test("dotted names use the imported namespace", async () => {
    const source = '---\nimports:\n  Ui: ./ui.ts\n---\n::Ui.Badge(label="ns")\n';
    const ui = `import Badge from "./Badge.whip";\nexport default { Badge };\n`;
    const { html } = await renderMd(source, {}, { "ui.ts": ui, "Badge.whip": BADGE });
    expect(html).toBe('<span class="badge">ns: 0</span>');
  });

  test("a directive inside a raw HTML block that swallows it still renders in place", async () => {
    const source = IMPORTS + '<pre>\n::Badge(label="p")\n  child\n</pre>\n';
    const { html, result } = await renderMd(source, { allowHtml: true }, FILES);
    expect(html).toBe('<pre>\n\n<span class="badge">p: 0</span>\n\n</pre>\n');
    expect(result.diagnostics).toEqual([]);
  });

  test("the module is a component like a compiled .whip file", () => {
    const { code } = compileMd(IMPORTS + "# Hi\n");
    expect(code).toContain('import * as $w from "whippet-lang/runtime";');
    expect(code).toContain("export default $w.component<$Props>({");
    expect(code).toContain('  name: "page",\n  id: "content/page",');
  });
});

describe("diagnostics", () => {
  test("an unimported component is WHIP6004 at its name, counting the frontmatter lines", () => {
    const result = compileMd(IMPORTS + 'Text\n\n::Calout(tone="x")\n');
    expect(where(result)).toEqual(["WHIP6004 9:3"]);
    expect(result.diagnostics[0]?.suggestion).toBe("Did you mean `Callout`?");
    expect(result.code).toBe("");
  });

  test("without anything close, the suggestion shows how to import it", () => {
    const result = compileMd("::Widget\n");
    expect(where(result)).toEqual(["WHIP6004 1:3"]);
    expect(result.diagnostics[0]?.suggestion).toContain("Widget: ./Widget.whip");
  });

  test("`::` without a name is WHIP6003", () => {
    expect(where(compileMd("::\n\n:: Callout\n"))).toEqual(["WHIP6003 1:1", "WHIP6003 3:1"]);
  });

  test("a lowercase name is WHIP6003 with the capitalized name suggested", () => {
    const result = compileMd("::callout\n");
    expect(where(result)).toEqual(["WHIP6003 1:3"]);
    expect(result.diagnostics[0]?.suggestion).toContain("::Callout");
  });

  test("text after the directive is WHIP6003", () => {
    const result = compileMd(IMPORTS + '::Badge(label="x") trailing\n::Badge (label="y")\n');
    expect(where(result)).toEqual(["WHIP6003 7:20", "WHIP6003 8:9"]);
    expect(result.diagnostics[0]?.suggestion).toContain("indented two spaces");
    expect(result.diagnostics[1]?.suggestion).toBe("Remove the space before `(`.");
  });

  test("template-only attributes are WHIP6005", () => {
    const result = compileMd(
      IMPORTS + '::Badge(label="x" on:click={go()} .active={true} style:color="red" bind:value={v})\n',
    );
    expect(where(result)).toEqual(["WHIP6005 7:19", "WHIP6005 7:35", "WHIP6005 7:50", "WHIP6005 7:68"]);
  });

  test("a repeated attribute is WHIP3001", () => {
    expect(where(compileMd(IMPORTS + '::Badge(label="a" label="b")\n'))).toEqual(["WHIP3001 7:19"]);
  });

  test("attribute syntax errors use the template codes", () => {
    expect(where(compileMd(IMPORTS + "::Badge(label=x)\n"))).toEqual(["WHIP2004 7:9"]);
    expect(where(compileMd(IMPORTS + "::Badge(count={1 +})\n"))[0]).toStartWith("WHIP2005 7:");
    expect(where(compileMd(IMPORTS + '::Badge(label="a"\n\nText\n'))).toEqual(["WHIP1004 7:8"]);
  });

  test("several problems are reported in one run, sorted by position", () => {
    const result = compileMd("---\nimports:\n  bad: ./x.whip\n---\n::Nope\n\n::\n");
    expect(where(result)).toEqual(["WHIP6002 3:3", "WHIP6004 5:3", "WHIP6003 7:1"]);
  });
});
