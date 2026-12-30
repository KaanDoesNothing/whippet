/**
 * Markdown rendering through the compiled module: every element, heading ids, the table of contents,
 * build-time highlighting and word counts.
 */
import { describe, expect, test } from "bun:test";
import { createSlugger, slugify } from "../../src/compiler/markdown/slug";
import { compileMd, renderMd, where } from "./load";

const html = async (source: string): Promise<string> => (await renderMd(source)).html;

describe("elements", () => {
  test("inline formatting", async () => {
    expect(await html("Some *em*, **strong**, ~~gone~~ and `a < b`.")).toBe(
      "<p>Some <em>em</em>, <strong>strong</strong>, <del>gone</del> and <code>a &lt; b</code>.</p>\n",
    );
  });

  test("blockquotes and thematic breaks", async () => {
    expect(await html("> Quoted\n\n***\n")).toBe("<blockquote>\n<p>Quoted</p>\n</blockquote>\n<hr>\n");
  });

  test("lists, nested lists and ordered lists with a start", async () => {
    expect(await html("- a\n  - b\n\n3. c\n4. d\n")).toBe(
      '<ul>\n<li>a<ul>\n<li>b</li>\n</ul>\n</li>\n</ul>\n<ol start="3">\n<li>c</li>\n<li>d</li>\n</ol>\n',
    );
    expect(await html("1. one\n")).toBe("<ol>\n<li>one</li>\n</ol>\n");
  });

  test("task lists", async () => {
    expect(await html("- [x] done\n- [ ] todo\n")).toBe(
      '<ul>\n<li><input type="checkbox" disabled checked> done</li>\n<li><input type="checkbox" disabled> todo</li>\n</ul>\n',
    );
  });

  test("tables with alignment use the align attribute, not inline styles", async () => {
    expect(await html("| a | b |\n|---|:-:|\n| 1 | 2 |\n")).toBe(
      '<table>\n<thead>\n<tr>\n<th>a</th>\n<th align="center">b</th>\n</tr>\n</thead>\n' +
        '<tbody>\n<tr>\n<td>1</td>\n<td align="center">2</td>\n</tr>\n</tbody>\n</table>\n',
    );
  });

  test("links, titles, reference links and images", async () => {
    expect(
      await html('[docs](/docs "The docs") and [ref] ![A *logo*](/logo.png "Logo")\n\n[ref]: https://x.dev\n'),
    ).toBe(
      '<p><a href="/docs" title="The docs">docs</a> and <a href="https://x.dev">ref</a> ' +
        '<img src="/logo.png" alt="A logo" title="Logo"></p>\n',
    );
  });

  test("autolinks get the scheme GFM implies", async () => {
    expect(await html("<https://a.dev> www.b.dev me@c.dev <d@e.org>")).toBe(
      '<p><a href="https://a.dev">https://a.dev</a> <a href="http://www.b.dev">www.b.dev</a> ' +
        '<a href="mailto:me@c.dev">me@c.dev</a> <a href="mailto:d@e.org">d@e.org</a></p>\n',
    );
  });

  test("character references are decoded once and escaped again", async () => {
    expect(await html("&copy; &amp; &lt;b&gt; \\*not em\\*")).toBe("<p>© &amp; &lt;b&gt; *not em*</p>\n");
  });

  test("`{` is literal text, not interpolation", async () => {
    expect(await html("Use {name} here.")).toBe("<p>Use {name} here.</p>\n");
  });
});

describe("headings", () => {
  test("get ids and are listed in order", async () => {
    const { html: out, module, result } = await renderMd("# Getting started\n\n## Install it!\n\n### With *Bun*\n");
    expect(out).toBe(
      '<h1 id="getting-started">Getting started</h1>\n<h2 id="install-it">Install it!</h2>\n' +
        '<h3 id="with-bun">With <em>Bun</em></h3>\n',
    );
    const expected = [
      { depth: 1, text: "Getting started", id: "getting-started" },
      { depth: 2, text: "Install it!", id: "install-it" },
      { depth: 3, text: "With Bun", id: "with-bun" },
    ];
    expect(result.headings).toEqual(expected);
    expect(module.headings).toEqual(expected);
  });

  test("repeated headings get numbered ids", async () => {
    const { result } = await renderMd("## Usage\n\n## Usage\n\n## Usage 1\n\n## Usage\n");
    expect(result.headings.map((h) => h.id)).toEqual(["usage", "usage-1", "usage-1-1", "usage-2"]);
  });

  test("a heading without letters or digits gets `section`", async () => {
    const { result } = await renderMd("## ???\n\n## !!!\n");
    expect(result.headings.map((h) => h.id)).toEqual(["section", "section-1"]);
  });

  test("setext headings work too", async () => {
    expect(await html("Title\n=====\n")).toBe('<h1 id="title">Title</h1>\n');
  });

  test("slugify keeps letters from every script", () => {
    expect(slugify("Ünïcode café 日本")).toBe("ünïcode-café-日本");
    expect(slugify("  a_b - c  ")).toBe("a_b---c");
    const slug = createSlugger();
    expect([slug("x"), slug("x-1"), slug("x")]).toEqual(["x", "x-1", "x-2"]);
  });
});

describe("code blocks", () => {
  test("without a highlighter, code is escaped and labelled with its language", async () => {
    expect(await html('```ts\nconst a = "<b>" && 1;\n```\n')).toBe(
      '<pre><code class="language-ts">const a = &quot;&lt;b&gt;&quot; &amp;&amp; 1;\n</code></pre>\n',
    );
  });

  test("fences without a language and indented code have no class", async () => {
    expect(await html("```\nplain\n```\n\n    indented <x>\n")).toBe(
      "<pre><code>plain\n</code></pre>\n<pre><code>indented &lt;x&gt;\n</code></pre>\n",
    );
  });

  test("the highlighter runs at compile time with the raw code and language", async () => {
    const calls: [string, string][] = [];
    const highlight = (code: string, lang: string): string => {
      calls.push([code, lang]);
      return `<div class="hl">${lang}</div>`;
    };
    const { html: out } = await renderMd("```ts title=x\nconst a = 1 < 2 && 'x';\n```\n\n```\nno lang\n```\n", {
      highlight,
    });
    expect(calls).toEqual([["const a = 1 < 2 && 'x';\n", "ts"]]);
    expect(out).toBe('<div class="hl">ts</div><pre><code>no lang\n</code></pre>\n');
  });

  test("a failing highlighter is a WHIP6006 warning on the fence, and the code is shown plain", async () => {
    const source = "# T\n\n```js\nfirst\n```\n\n- item\n\n  ```nope\n  broken\n  ```\n";
    const highlight = (code: string, lang: string): string => {
      if (lang === "nope") throw new Error("Unknown language nope");
      return `<i>${code}</i>`;
    };
    const { html: out, result } = await renderMd(source, { highlight });
    expect(where(result)).toEqual(["WHIP6006 9:3"]);
    expect(result.diagnostics[0]?.severity).toBe("warning");
    expect(result.diagnostics[0]?.message).toContain("Unknown language nope");
    expect(out).toContain('<pre><code class="language-nope">broken\n</code></pre>');
  });

  test("a failing highlighter on a fence the scanner cannot see points at the body", () => {
    const highlight = (): string => {
      // A highlighter may throw anything; the message must still say why.
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- the point of the test.
      throw "not an Error";
    };
    const result = compileMd("---\na: 1\n---\n> ```zz\n> x\n> ```\n", { highlight });
    expect(where(result)).toEqual(["WHIP6006 4:1"]);
    expect(result.diagnostics[0]?.message).toContain("not an Error");
  });

  test("a fence that is never closed runs to the end", async () => {
    expect(await html("```\n::NotADirective\n")).toBe("<pre><code>::NotADirective\n</code></pre>\n");
  });

  test("a backtick line whose info has a backtick is not a fence", async () => {
    expect(await html("```a`b\n")).toBe("<p>```a`b</p>\n");
  });
});

describe("words", () => {
  test("counts prose and skips code blocks", () => {
    expect(compileMd("# Two words\n\nThree more words, `inline` counts.\n\n```\nnot counted at all\n```\n").words).toBe(
      7,
    );
  });
});
